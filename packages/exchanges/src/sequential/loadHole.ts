import { DAY, MINUTE, isoDay, type Trade } from '@tapelog/core';
import type { Hole } from '../types.ts';

/** A trade of an exchange that numbers the trades of a ticker one by one, so a jump in ids is a gap. */
export type SequentialTrade = Trade & { id: number };

const BATCH = 20_000;
/** A shorter hole loads faster through REST than from a daily archive. */
const ARCHIVE_MIN_MS = 30 * MINUTE;

export interface Sources {
  /** Trades of an archive day by its name in batches, undefined when it is not published. */
  readDay: (
    day: string,
  ) => Promise<AsyncIterable<SequentialTrade[]> | Iterable<SequentialTrade[]> | undefined>;
  tradesFrom: (id: number) => Promise<SequentialTrade[]>;
  /** The first trades at or after a time. */
  tradesSince: (ts: number) => Promise<SequentialTrade[]>;
  /** How far back REST finds trades. */
  restDepthMs: number;
  now: () => number;
}

export interface Options {
  /** The exchange, for error messages. */
  name: string;
  /** Where archive days start, from UTC midnight: OKX days start at 16:00 UTC the day before, so -8 h. */
  dayOffsetMs?: number;
  /** No trade happened before this time. */
  listedTs?: number;
  /** True for the first trade of a ticker: it proves that days without an archive before it had no trades. */
  isFirst?: (trade: SequentialTrade) => boolean;
}

const missing = (from: number, to: number) => new Error(`Missing trades ${from}–${to}`);

/** Takes closed days from archives and the rest from REST, checking that ids follow one another. */
export async function* loadHole(
  { after, fromTs, before }: Hole,
  sources: Sources,
  { name, dayOffsetMs = 0, listedTs, isFirst }: Options,
): AsyncGenerator<SequentialTrade[]> {
  const endId = before.id as number;
  let nextId = after && (after.id as number) + 1;
  /** Without a stored trade before the hole, history starts here even when an archive day starts earlier. */
  const startTs = Math.max(fromTs, listedTs ?? -Infinity);
  let ts = Math.max(after?.ts ?? fromTs, listedTs ?? -Infinity);
  /** Days without an archive were passed while looking for the first trade. */
  let isSkipped = false;
  let missingDay: string | undefined;

  const archiveDay = (time: number) => isoDay(time - dayOffsetMs);
  const archiveDayStart = (time: number) =>
    Math.floor((time - dayOffsetMs) / DAY) * DAY + dayOffsetMs;

  /** True when the trade belongs to the hole. */
  const take = (trade: SequentialTrade) => {
    if (nextId === undefined && trade.ts < startTs) return false;
    if (isSkipped && !isFirst?.(trade)) throw new Error(`${name} has no archive for this history`);
    isSkipped = false;
    if (trade.id >= endId || (nextId !== undefined && trade.id < nextId)) return false;
    if (nextId !== undefined && trade.id > nextId) throw missing(nextId, trade.id - 1);
    nextId = trade.id + 1;
    ts = trade.ts;
    return true;
  };

  while (nextId === undefined ? ts < before.ts : nextId < endId) {
    const nextDay = archiveDayStart(ts) + DAY;
    const isClosed = nextDay <= archiveDayStart(sources.now());
    const isLong = Math.min(nextDay, before.ts) - ts >= ARCHIVE_MIN_MS;
    const isInRest = sources.now() - ts < sources.restDepthMs;
    const day = archiveDay(ts);
    const isArchived =
      isClosed && day !== missingDay && (isLong || !isInRest || nextId === undefined);
    const trades = isArchived ? await sources.readDay(day) : undefined;
    if (isArchived && !trades) missingDay = day;
    if (trades) {
      let batch: SequentialTrade[] = [];
      for await (const part of trades) {
        for (const trade of part) if (take(trade)) batch.push(trade);
        if (batch.length < BATCH) continue;
        yield batch;
        batch = [];
      }
      if (batch.length) yield batch;
      // The day includes the end of the hole, so reading it again would not help.
      if (nextId !== undefined && nextId < endId && before.ts < nextDay)
        throw missing(nextId, endId - 1);
      ts = Math.max(ts, Math.min(nextDay, before.ts));
    } else if (nextId === undefined && !isInRest) {
      // Only the first trade of a ticker can prove that nothing was traded on the passed days.
      if (!isFirst) throw new Error(`${name} has no archive for this history`);
      isSkipped = true;
      ts = nextDay;
    } else {
      const found = await (nextId === undefined
        ? sources.tradesSince(ts)
        : sources.tradesFrom(nextId));
      if (!found.length) throw new Error(`${name} returned no trades`);
      const taken = found.filter(take);
      if (!taken.length && nextId !== undefined) throw missing(nextId, endId - 1);
      if (!taken.length) return; // the ticker had not traded before the hole ended
      yield taken;
    }
  }
}
