import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import { pipeline } from 'node:stream';
import { createInflateRaw } from 'node:zlib';

const NEWLINE = 10;
/** The end record is 22 bytes, followed by a comment of up to 64 KiB. */
const END_SEARCH = 22 + 0xffff;
const CHUNK = 256 * 1024;

/** Where the packed data of a single-file zip lies. Sizes and offsets come from the central directory. */
async function locateSingle(path: string): Promise<{ start: number; length: number }> {
  const file = await open(path);
  try {
    const read = async (position: number, length: number) =>
      (await file.read(Buffer.alloc(length), 0, length, position)).buffer;
    const { size } = await file.stat();
    const tailStart = Math.max(0, size - END_SEARCH);
    const tail = await read(tailStart, size - tailStart);
    const end = tail.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
    if (end < 0 || tail.readUInt16LE(end + 10) !== 1)
      throw new Error(`Expected a zip with one file: ${path}`);
    const entry = await read(tail.readUInt32LE(end + 16), 46);
    const local = entry.readUInt32LE(42);
    const header = await read(local, 30);
    return {
      start: local + 30 + header.readUInt16LE(26) + header.readUInt16LE(28),
      length: entry.readUInt32LE(20),
    };
  } finally {
    await file.close();
  }
}

/** The chunks cut where a line ends, so that each holds whole lines. The last one may lack its line end. */
async function* wholeLines(chunks: AsyncIterable<Buffer>): AsyncGenerator<Buffer> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of chunks) {
    const end = chunk.lastIndexOf(NEWLINE) + 1;
    if (end === 0) {
      rest = Buffer.concat([rest, chunk]);
      continue;
    }
    yield Buffer.concat([rest, chunk.subarray(0, end)]);
    rest = chunk.subarray(end);
  }
  if (rest.length) yield rest;
}

/**
 * The rows of a single-file zip, inflated while it is read and parsed from whole lines, one batch per chunk. A busy
 * day is hundreds of MB unpacked, so it is never held in memory at once.
 */
export async function* unzipRows<T>(
  path: string,
  parse: (lines: Buffer) => Iterable<T>,
): AsyncGenerator<T[]> {
  const { start, length } = await locateSingle(path);
  if (length === 0) return;
  // pipeline destroys both streams when either fails or the reader stops early, and the error ends the iteration,
  // so the callback has nothing left to do.
  const packed = createReadStream(path, { start, end: start + length - 1, highWaterMark: CHUNK });
  const text = pipeline(packed, createInflateRaw({ chunkSize: CHUNK }), () => {});
  for await (const lines of wholeLines(text)) yield [...parse(lines)];
}
