import { existsSync, mkdtempSync, readdirSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { archiveFolder } from '../node/index.ts';
import type { ArchiveFiles } from './ArchiveFiles.ts';
import { deleteOldDays, readArchive } from './readArchive.ts';
import { unpack } from './unpack.ts';

let dir: string;
let files: ArchiveFiles;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tapelog-archive-'));
  files = archiveFolder(dir);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

/**
 * Resolves once every pending promise reaction has run: Node empties the microtask queue before it runs an immediate.
 * Taking and handing over turns involves no timer or I/O, so a turn not handed over by then never is.
 */
const drainMicrotasks = () =>
  new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

async function* batches() {
  yield [1];
  yield [2];
}

it('downloads or reads at most two archives at once in the process', async () => {
  const downloads: string[] = [];
  const open = (name: string) =>
    readArchive(
      files,
      name,
      async () => {
        downloads.push(name);
        writeFileSync(join(dir, name), '');
        return true;
      },
      batches,
    );
  const first = (await open('a'))![Symbol.asyncIterator]();
  const second = (await open('b'))![Symbol.asyncIterator]();
  expect((await first.next()).value).toEqual([1]);
  expect((await second.next()).value).toEqual([1]);
  let isThirdOpen = false;
  const third = open('c').then((parts) => {
    isThirdOpen = true;
    return parts;
  });
  await drainMicrotasks();
  expect(downloads).toEqual(['a', 'b']);
  expect(isThirdOpen).toBe(false);
  // Stopping a reading ends its turn as reading to the end does.
  await first.return!(undefined);
  const reader = (await third)![Symbol.asyncIterator]();
  expect(downloads).toEqual(['a', 'b', 'c']);
  const fourth = open('d');
  expect((await second.next()).value).toEqual([2]);
  expect((await second.next()).done).toBe(true);
  await fourth;
  expect(downloads).toEqual(['a', 'b', 'c', 'd']);
  await reader.return!(undefined);
});

it('ends the turn of an archive that is not published or fails to download', async () => {
  for (let i = 0; i < 3; i++)
    expect(await readArchive(files, 'x', async () => false, batches)).toBeUndefined();
  for (let i = 0; i < 3; i++) {
    const failing = readArchive(files, 'x', () => Promise.reject(new Error('offline')), batches);
    await expect(failing).rejects.toThrow('offline');
  }
  expect(await readArchive(files, 'x', async () => true, batches)).toBeDefined();
});

it('deletes an archive that fails to read, so that the next attempt downloads it again', async () => {
  const path = join(dir, 'day.zip');
  writeFileSync(path, 'broken');
  const parts = await readArchive(
    files,
    'day.zip',
    async () => true,
    () => {
      throw new Error('Expected a zip with one file');
    },
  );
  await expect(Array.fromAsync(parts!)).rejects.toThrow('Expected a zip');
  expect(existsSync(path)).toBe(false);
});

it('keeps an archive that fails to read because of the file system', async () => {
  const path = join(dir, 'day.zip');
  writeFileSync(path, 'good');
  const busy = Object.assign(new Error('EBUSY: resource busy or locked'), {
    code: 'EBUSY',
    syscall: 'open',
  });
  const parts = await readArchive(
    files,
    'day.zip',
    async () => true,
    () => {
      throw busy;
    },
  );
  await expect(Array.fromAsync(parts!)).rejects.toBe(busy);
  expect(existsSync(path)).toBe(true);
});

/** The chunks of a gzip file, each as a batch. */
async function* gunzip(archive: Blob) {
  for await (const chunk of unpack(archive, 'gzip')) yield [chunk];
}

it('keeps an archive that cannot be read from the disk', async () => {
  const path = join(dir, 'day.zip');
  writeFileSync(path, 'x'.repeat(1000));
  const parts = await readArchive(
    files,
    'day.zip',
    async () => true,
    (archive) => {
      truncateSync(path, 10); // a file that changed since it was opened refuses to be read
      return gunzip(archive);
    },
  );
  await expect(Array.fromAsync(parts!)).rejects.toThrow('could not be read');
  expect(existsSync(path)).toBe(true);
});

it('deletes an archive that fails to unpack', async () => {
  const path = join(dir, 'day.zip');
  writeFileSync(path, 'not gzip');
  const parts = await readArchive(files, 'day.zip', async () => true, gunzip);
  await expect(Array.fromAsync(parts!)).rejects.toThrow('incorrect header check');
  expect(existsSync(path)).toBe(false);
});

it('keeps an archive whose reader stops early', async () => {
  const path = join(dir, 'day.zip');
  writeFileSync(path, 'good');
  const rows = (await readArchive(files, 'day.zip', async () => true, batches))![
    Symbol.asyncIterator
  ]();
  await rows.next();
  await rows.return!(undefined);
  expect(existsSync(path)).toBe(true);
});

it('deletes archives of days before the 9 days of history kept, and nothing else', async () => {
  const names = [
    'BTCUSDT2026-12-12.csv.gz',
    'BTCUSDT2026-12-13.csv.gz',
    'BTC-USDT-SWAP-trades-2026-12-12.zip',
    'BTC-USDT-SWAP-trades-2026-12-13.zip',
    'BTCUSDT2026-12-21.csv.gz',
    'notes-2026-01-01.txt',
  ];
  for (const name of names) writeFileSync(join(dir, name), '');
  await deleteOldDays(files, Date.parse('2026-12-22T15:00:00Z'));
  expect(readdirSync(dir).sort()).toEqual(
    [
      'BTCUSDT2026-12-13.csv.gz',
      'BTC-USDT-SWAP-trades-2026-12-13.zip',
      'BTCUSDT2026-12-21.csv.gz',
      'notes-2026-01-01.txt',
    ].sort(),
  );
  await deleteOldDays(archiveFolder(join(dir, 'missing')), Date.now());
});
