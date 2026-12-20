import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { inflateRaw } from 'node:zlib';
import type { Instrument } from '@tapelog/contracts';
import { toCoins, type BinanceTrade } from './types.ts';

const ATTEMPTS = 4;

/** undefined when the file does not exist. */
async function get(url: string): Promise<Buffer | undefined> {
	for (let attempt = 1; ; attempt++) {
		try {
			const response = await fetch(url, { signal: AbortSignal.timeout(180_000) });
			if (response.status === 404) return undefined;
			if (!response.ok) throw new Error(`Binance archive ${response.status}`);
			return Buffer.from(await response.arrayBuffer());
		} catch (error) {
			if (attempt === ATTEMPTS) throw error;
			await sleep(1000 * 2 ** attempt);
		}
	}
}

/** Path of the archive for a day, downloaded once and checked. undefined when it is not published. */
async function downloadDay(dir: string, base: string, symbol: string, day: string): Promise<string | undefined> {
	const name = `${symbol}-aggTrades-${day}.zip`;
	const path = join(dir, name);
	if (existsSync(path)) return path;
	const url = `${base}/${encodeURIComponent(symbol)}/${encodeURIComponent(name)}`;
	const [zip, checksum] = await Promise.all([get(url), get(`${url}.CHECKSUM`)]);
	if (!zip || !checksum) return undefined;
	const expected = checksum.toString().split(/\s/)[0];
	if (createHash('sha256').update(zip).digest('hex') !== expected) {
		throw new Error(`Checksum mismatch: ${name}`);
	}
	await mkdir(dir, { recursive: true });
	await writeFile(`${path}.part`, zip);
	await rename(`${path}.part`, path);
	return path;
}

/** Unpacks a single-file zip. The size comes from the central directory. */
export async function unzipSingle(zip: Buffer): Promise<Buffer> {
	const end = zip.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
	if (end < 0 || zip.readUInt16LE(end + 10) !== 1) throw new Error('Expected a zip with one file');
	const entry = zip.readUInt32LE(end + 16);
	const local = zip.readUInt32LE(entry + 42);
	const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
	return promisify(inflateRaw)(zip.subarray(start, start + zip.readUInt32LE(entry + 20)));
}

const COMMA = 44;
const DOT = 46;
const NEWLINE = 10;
const LETTER_T = 116;
const CAPITAL_T = 84;
const ZERO = 48;
/** Spot archives count time in microseconds, the rest in milliseconds. */
const MICROSECONDS_FROM = 1e14;
const isDigit = (byte: number | undefined) => byte !== undefined && byte >= ZERO && byte <= 57;

/** Rows: agg_trade_id,price,quantity,first_trade_id,last_trade_id,transact_time,is_buyer_maker. Spot adds one more field. */
export function* parseAggTrades(csv: Buffer, contractUsd: number | null = null): Generator<BinanceTrade> {
	let at = isDigit(csv[0]) ? 0 : csv.indexOf(NEWLINE) + 1;
	const field = () => {
		let value = 0;
		let scale = 1;
		let fraction = false;
		for (; csv[at] !== COMMA; at++) {
			const byte = csv[at];
			if (byte === DOT) fraction = true;
			else if (isDigit(byte)) {
				value = value * 10 + byte! - ZERO;
				if (fraction) scale *= 10;
			} else throw new Error(`Unexpected character at ${at}`);
		}
		at++;
		return value / scale;
	};
	while (at < csv.length) {
		const id = field();
		const price = field();
		const size = field();
		field();
		field();
		const time = field();
		const ts = time >= MICROSECONDS_FROM ? Math.floor(time / 1000) : time;
		// The buyer was the maker, so the aggressor sold.
		const side = csv[at] === LETTER_T || csv[at] === CAPITAL_T ? -1 : 1;
		const end = csv.indexOf(NEWLINE, at);
		at = end < 0 ? csv.length : end + 1;
		yield { id, ts, price, qty: toCoins(size, price, contractUsd), side };
	}
}

export async function readArchiveDay(
	dir: string,
	base: string,
	{ symbol, contractUsd }: Instrument,
	day: string,
): Promise<Iterable<BinanceTrade> | undefined> {
	const path = await downloadDay(dir, base, symbol, day);
	return path === undefined ? undefined : parseAggTrades(await unzipSingle(await readFile(path)), contractUsd);
}
