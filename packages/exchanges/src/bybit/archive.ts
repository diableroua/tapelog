import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { DAY, SECOND, dayStart, isoDay, type Trade } from '@tapelog/core';
import { downloadFile } from '../archive/downloadFile.ts';
import { sideOf } from './trades.ts';

const BASE = 'https://public.bybit.com/trading';

export type TimeRounding = 'truncate' | 'round';

/**
 * PENDING DECISION, settled by the overnight comparison with the archive of 2026-12-21 (after 01:30 UTC on
 * 2026-12-22): how the archive time, in seconds with up to 4 decimals, gives the stream's ms T of the same trade.
 * - 'truncate' (chosen until then): the 4th decimal is dropped.
 * - 'round': to the nearest ms, half up.
 */
export const ARCHIVE_TIME: TimeRounding = 'truncate';

/** Whole seconds, then up to 4 decimals with trailing zeros stripped: 1797724801.01 is 10 ms past the second. */
const TIMESTAMP = /^(\d+)(?:\.(\d{1,4}))?$/;

/** The time of an archive row in ms, computed from the digits, so that no float error can move a trade to another ms. */
export function archiveMs(text: string, rounding: TimeRounding = ARCHIVE_TIME): number {
	const match = TIMESTAMP.exec(text);
	if (!match) throw new Error(`Bybit archive time ${text}`);
	const seconds = Number(match[1]);
	const tenthsOfMs = Number((match[2] ?? '').padEnd(4, '0'));
	const ms = Math.floor((rounding === 'round' ? tenthsOfMs + 5 : tenthsOfMs) / 10);
	// Rounding moves a trade of the last half ms of a day to midnight, where the next day's file starts. It stays in
	// the day of its file: HoleCursor takes a day as [start, end), and the next file has its own trades at midnight.
	return Math.min(seconds * SECOND + ms, dayStart(seconds * SECOND) + DAY - 1);
}

/** Rows: timestamp,symbol,side,size,price,tickDirection,trdMatchID,grossValue,homeNotional,foreignNotional,RPI. */
function parseRow(line: string, rounding: TimeRounding): Trade {
	const [timestamp, , side, size, price, , id] = line.split(',', 7);
	if (id === undefined) throw new Error(`Bybit archive row ${line}`);
	return { id, ts: archiveMs(timestamp!, rounding), price: Number(price), qty: Number(size), side: sideOf(side!) };
}

const isRow = (line: string) => line !== '' && !line.startsWith('timestamp,');

/** The trades of archive text arriving in chunks, oldest first, one batch per chunk. RPI fills are ordinary trades. */
export async function* parseArchive(
	chunks: AsyncIterable<string> | Iterable<string>,
	rounding: TimeRounding = ARCHIVE_TIME,
): AsyncGenerator<Trade[]> {
	/** The start of a line whose end comes with the next chunk. */
	let rest = '';
	for await (const chunk of chunks) {
		const lines = (rest + chunk).split('\n');
		rest = lines.pop()!;
		const trades = lines.filter(isRow).map((line) => parseRow(line, rounding));
		if (trades.length) yield trades;
	}
	if (isRow(rest)) yield [parseRow(rest, rounding)];
}

/** The text of a gzip file, decompressed while it is read: a day is about 91 MB packed and 2.6M rows. */
function gunzipped(path: string): AsyncIterable<string> {
	// pipeline destroys both streams when either fails or the reader stops early, and the error ends the iteration,
	// so the callback has nothing left to do.
	const text = pipeline(createReadStream(path), createGunzip(), () => {});
	return text.setEncoding('latin1');
}

/**
 * The trades of a closed UTC day, downloaded once into dir and read as a stream. Undefined when Bybit has not
 * published the day: it does around 01:10 UTC the next day.
 */
export async function readArchiveDay(
	dir: string,
	symbol: string,
	dayTs: number,
): Promise<AsyncIterable<Trade[]> | undefined> {
	const name = `${symbol}${isoDay(dayTs)}.csv.gz`;
	const path = join(dir, name);
	const url = `${BASE}/${encodeURIComponent(symbol)}/${encodeURIComponent(name)}`;
	const isPublished = await downloadFile(url, path, { name: 'Bybit archive' });
	return isPublished ? parseArchive(gunzipped(path)) : undefined;
}
