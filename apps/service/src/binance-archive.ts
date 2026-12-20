import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { inflateRaw } from 'node:zlib';
import type { Trade } from '@tapelog/core';

const BASE = 'https://data.binance.vision/data/futures/um/daily/aggTrades';
const DIR = 'data/binance';

export class HttpError extends Error {
	status: number;
	constructor(status: number, url: string) {
		super(`${status} ${url}`);
		this.status = status;
	}
}

async function get(url: string): Promise<Buffer> {
	for (let attempt = 1; ; attempt++) {
		try {
			const res = await fetch(url, { signal: AbortSignal.timeout(180_000) });
			if (!res.ok) throw new HttpError(res.status, url);
			return Buffer.from(await res.arrayBuffer());
		} catch (error) {
			if (attempt === 4 || (error instanceof HttpError && error.status === 404)) throw error;
			await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
		}
	}
}

/** Downloads the archive for a day, verifies its checksum and returns the path. */
export async function downloadDay(symbol: string, day: string): Promise<string> {
	const name = `${symbol}-aggTrades-${day}.zip`;
	const path = `${DIR}/${name}`;
	if (existsSync(path)) return path;
	const url = `${BASE}/${symbol}/${name}`;
	const [zip, checksum] = await Promise.all([get(url), get(`${url}.CHECKSUM`)]);
	const expected = checksum.toString().split(/\s/)[0];
	if (createHash('sha256').update(zip).digest('hex') !== expected) {
		throw new Error(`Checksum mismatch: ${name}`);
	}
	await mkdir(DIR, { recursive: true });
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
const ZERO = 48;
const isDigit = (byte: number | undefined) => byte !== undefined && byte >= ZERO && byte <= 57;

/** Rows: agg_trade_id,price,quantity,first_trade_id,last_trade_id,transact_time,is_buyer_maker */
export function* parseAggTrades(csv: Buffer): Generator<Trade> {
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
		const qty = field();
		field();
		field();
		const ts = field();
		// The buyer was the maker, so the aggressor sold.
		const side = csv[at] === LETTER_T ? -1 : 1;
		const end = csv.indexOf(NEWLINE, at);
		at = end < 0 ? csv.length : end + 1;
		yield { id, ts, price, qty, side };
	}
}

export async function readDay(symbol: string, day: string): Promise<Generator<Trade>> {
	return parseAggTrades(await unzipSingle(await readFile(await downloadDay(symbol, day))));
}
