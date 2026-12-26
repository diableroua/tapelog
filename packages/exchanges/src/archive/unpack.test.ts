import { createHash } from 'node:crypto';
import {
  closeSync,
  fstatSync,
  mkdtempSync,
  openSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { archiveFolder } from '../node/index.ts';
import { unpack } from './unpack.ts';

/** Text that packs badly: over 1 MB packed, so a reader that stops at the first chunk leaves most of it unread. */
const text = Array.from({ length: 40_000 }, (_, i) =>
  createHash('sha256').update(String(i)).digest('hex'),
).join('\n');
let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'tapelog-unpack-'));
  const packed = gzipSync(text);
  writeFileSync(join(dir, 'day.gz'), packed);
  packed.fill(0xff, 300_000, 300_100);
  writeFileSync(join(dir, 'damaged.gz'), packed);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const open = (name = 'day.gz') => archiveFolder(dir).open(name);

const ANY = Array.from({ length: 1024 }, (_, fd) => fd);
/** The descriptors of this process open on a file. Deleting it proves nothing: that works on an open file. */
function openOn(name: string, among = ANY) {
  const file = statSync(join(dir, name), { bigint: true });
  return among.filter((fd) => {
    try {
      const { dev, ino } = fstatSync(fd, { bigint: true });
      return dev === file.dev && ino === file.ino;
    } catch {
      return false; // not a descriptor in use
    }
  });
}

/**
 * Node closes a file a moment after it is read. All descriptors are tried only once: garbage collection closes files
 * too, and the errors of trying them again and again would bring it on and hide a file left open.
 */
async function expectClosed(name = 'day.gz') {
  let left = openOn(name);
  await vi.waitFor(() => {
    left = openOn(name, left);
    expect(left).toEqual([]);
  });
}

it('gives the unpacked bytes in order', async () => {
  const chunks = await Array.fromAsync(unpack(await open(), 'gzip'));
  expect(chunks.length).toBeGreaterThan(1);
  expect((await new Blob(chunks).text()) === text).toBe(true);
});

it('finds a file that is open', () => {
  const fd = openSync(join(dir, 'day.gz'), 'r');
  expect(openOn('day.gz')).toEqual([fd]);
  closeSync(fd);
  expect(openOn('day.gz')).toEqual([]);
});

it('leaves no file open when its reader stops early', async () => {
  for (let i = 0; i < 10; i++) {
    const chunks = unpack(await open(), 'gzip');
    expect((await chunks.next()).done).toBe(false);
    await chunks.return(undefined);
  }
  await expectClosed();
});

it('leaves no file open when its reader fails', async () => {
  const parse = (chunk: Uint8Array) => {
    throw new Error(`row ${chunk.length}`);
  };
  const read = async () => {
    for await (const chunk of unpack(await open(), 'gzip')) parse(chunk);
  };
  await expect(read()).rejects.toThrow('row');
  await expectClosed();
});

it('leaves no file open when it does not unpack', async () => {
  await expect(Array.fromAsync(unpack(await open('damaged.gz'), 'gzip'))).rejects.toThrow();
  await expectClosed('damaged.gz');
});
