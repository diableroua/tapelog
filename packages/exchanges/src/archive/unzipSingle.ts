import { promisify } from 'node:util';
import { inflateRaw } from 'node:zlib';

/** Unpacks a single-file zip. The size comes from the central directory. */
export async function unzipSingle(zip: Buffer): Promise<Buffer> {
	const end = zip.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
	if (end < 0 || zip.readUInt16LE(end + 10) !== 1) throw new Error('Expected a zip with one file');
	const entry = zip.readUInt32LE(end + 16);
	const local = zip.readUInt32LE(entry + 42);
	const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
	return promisify(inflateRaw)(zip.subarray(start, start + zip.readUInt32LE(entry + 20)));
}
