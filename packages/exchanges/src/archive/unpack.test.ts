import { gzipSync } from 'node:zlib';
import { expect, it, vi } from 'vitest';
import { unpack } from './unpack.ts';

const text = Array.from({ length: 200_000 }, (_, i) => i).join();
const packed = new Uint8Array(gzipSync(text));

it('gives the unpacked bytes in order', async () => {
  const chunks = await Array.fromAsync(unpack(new Blob([packed]), 'gzip'));
  expect(chunks.length).toBeGreaterThan(1);
  expect(await new Blob(chunks).text()).toBe(text);
});

it('stops reading the file when its reader stops early', async () => {
  const cancel = vi.fn();
  const file = new Blob();
  // The first half of a file: the rest never comes.
  file.stream = () =>
    new ReadableStream({
      start: (controller) => controller.enqueue(packed.slice(0, packed.length / 2)),
      cancel,
    });
  const chunks = unpack(file, 'gzip');
  expect((await chunks.next()).done).toBe(false);
  await chunks.return(undefined);
  await vi.waitFor(() => expect(cancel).toHaveBeenCalled());
});
