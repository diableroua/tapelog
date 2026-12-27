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
import { constants, deflateRawSync } from 'node:zlib';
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
  writeFileSync(join(dir, 'day.bin'), deflateRawSync(text));
  // Cut where a block ends, so that what follows is no block at all: damage inside one can pass for other text.
  const blocks = deflateRawSync(text, { finishFlush: constants.Z_FULL_FLUSH });
  writeFileSync(join(dir, 'damaged.bin'), Buffer.concat([blocks, Buffer.alloc(600_000, 0xff)]));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const open = (name = 'day.bin') => archiveFolder(dir).open(name);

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
async function expectClosed(name = 'day.bin') {
  let left = openOn(name);
  await vi.waitFor(() => {
    left = openOn(name, left);
    expect(left).toEqual([]);
  });
}

it('gives the unpacked bytes in order', async () => {
  const chunks = await Array.fromAsync(unpack(await open()));
  expect(chunks.length).toBeGreaterThan(1);
  expect((await new Blob(chunks).text()) === text).toBe(true);
});

it('finds a file that is open', () => {
  const fd = openSync(join(dir, 'day.bin'), 'r');
  expect(openOn('day.bin')).toEqual([fd]);
  closeSync(fd);
  expect(openOn('day.bin')).toEqual([]);
});

it('leaves no file open when its reader stops early', async () => {
  for (let i = 0; i < 10; i++) {
    const chunks = unpack(await open());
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
    for await (const chunk of unpack(await open())) parse(chunk);
  };
  await expect(read()).rejects.toThrow('row');
  await expectClosed();
});

it('leaves no file open when it does not unpack', async () => {
  await expect(Array.fromAsync(unpack(await open('damaged.bin')))).rejects.toThrow(
    'invalid block type',
  );
  await expectClosed('damaged.bin');
});
