import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { SECOND, isoDay, type Trade } from '@tapelog/core';
import { downloadFile } from '../archive/downloadFile.ts';
import { deleteOldDays, readArchive } from '../archive/readArchive.ts';
import { sideOf } from './trades.ts';

const BASE = 'https://public.bybit.com/trading';

/** Whole seconds, then up to 4 decimals with trailing zeros stripped: 1797724801.01 is 10 ms past the second. */
const TIMESTAMP = /^(\d+)(?:\.(\d{1,4}))?$/;

/**
 * The time of an archive row in ms, computed from the digits, so that no float error can move a trade to another ms.
 * The 4th decimal is dropped: that gives the stream's T of the same trade (1.53M trades of 2026-12-21 compared).
 */
export function archiveMs(text: string): number {
  const match = TIMESTAMP.exec(text);
  if (!match) throw new Error(`Bybit archive time ${text}`);
  return Number(match[1]) * SECOND + Number((match[2] ?? '').padEnd(4, '0').slice(0, 3));
}

/** Rows: timestamp,symbol,side,size,price,tickDirection,trdMatchID,grossValue,homeNotional,foreignNotional,RPI. */
function parseRow(line: string): Trade {
  const [timestamp, , side, size, price, , id] = line.split(',', 7);
  if (id === undefined) throw new Error(`Bybit archive row ${line}`);
  return {
    id,
    ts: archiveMs(timestamp!),
    price: Number(price),
    qty: Number(size),
    side: sideOf(side!),
  };
}

const isRow = (line: string) => line !== '' && !line.startsWith('timestamp,');

/** The trades of archive text arriving in chunks, oldest first, one batch per chunk. RPI fills are ordinary trades. */
export async function* parseArchive(
  chunks: AsyncIterable<string> | Iterable<string>,
): AsyncGenerator<Trade[]> {
  /** The start of a line whose end comes with the next chunk. */
  let rest = '';
  for await (const chunk of chunks) {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop()!;
    const trades = lines.filter(isRow).map(parseRow);
    if (trades.length) yield trades;
  }
  if (isRow(rest)) yield [parseRow(rest)];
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
 * published the day: it does around 01:10 UTC the next day. Days older than the history kept are deleted.
 */
export async function readArchiveDay(
  dir: string,
  symbol: string,
  dayTs: number,
): Promise<AsyncIterable<Trade[]> | undefined> {
  const name = `${symbol}${isoDay(dayTs)}.csv.gz`;
  const path = join(dir, name);
  const url = `${BASE}/${encodeURIComponent(symbol)}/${encodeURIComponent(name)}`;
  await deleteOldDays(dir, Date.now());
  return readArchive(
    path,
    () => downloadFile(url, path, { name: 'Bybit archive' }),
    () => parseArchive(gunzipped(path)),
  );
}
