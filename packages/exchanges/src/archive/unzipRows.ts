import { unpack } from './unpack.ts';

const NEWLINE = 10;
/** The end record is 22 bytes, followed by a comment of up to 64 KiB. */
const END_LENGTH = 22;
const END_SEARCH = END_LENGTH + 0xffff;
const END_SIGNATURE = 0x06054b50;

/** The packed data of a single-file zip. Sizes and offsets come from the central directory. */
async function packedSingle(zip: Blob): Promise<Blob> {
  const read = async (start: number, length: number) =>
    new DataView(await zip.slice(start, start + length).arrayBuffer());
  const tail = await read(Math.max(0, zip.size - END_SEARCH), END_SEARCH);
  let end = tail.byteLength - END_LENGTH;
  while (end >= 0 && tail.getUint32(end, true) !== END_SIGNATURE) end--;
  if (end < 0 || tail.getUint16(end + 10, true) !== 1)
    throw new Error('Expected a zip with one file');
  const entry = await read(tail.getUint32(end + 16, true), 46);
  const local = entry.getUint32(42, true);
  const header = await read(local, 30);
  const start = local + 30 + header.getUint16(26, true) + header.getUint16(28, true);
  const packedEnd = start + entry.getUint32(20, true);
  // `slice` would cut the data short without a word: a damaged archive could pass for an empty one.
  if (packedEnd > zip.size) throw new Error('The zip is cut short or damaged');
  return zip.slice(start, packedEnd);
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const joined = new Uint8Array(a.length + b.length);
  joined.set(a);
  joined.set(b, a.length);
  return joined;
}

/** The chunks cut where a line ends, so that each holds whole lines. The last one may lack its line end. */
async function* wholeLines(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
  let rest = new Uint8Array(0) as Uint8Array;
  for await (const chunk of chunks) {
    const end = chunk.lastIndexOf(NEWLINE) + 1;
    if (end === 0) {
      rest = concat(rest, chunk);
      continue;
    }
    yield concat(rest, chunk.subarray(0, end));
    rest = chunk.subarray(end);
  }
  if (rest.length) yield rest;
}

/** The rows of a single-file zip, parsed from whole lines while it is unpacked, one batch per chunk. */
export async function* unzipRows<T>(
  zip: Blob,
  parse: (lines: Uint8Array) => Iterable<T>,
): AsyncGenerator<T[]> {
  const packed = await packedSingle(zip);
  if (packed.size === 0) return;
  for await (const lines of wholeLines(unpack(packed, 'deflate-raw'))) yield [...parse(lines)];
}
