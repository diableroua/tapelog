import { DAY, HOUR, MINUTE, dayStart, isoDay, isoTime, type Trade } from '@tapelog/core';
import type { ArchiveFiles } from '../archive/ArchiveFiles.ts';
import { HistoryLimit } from '../HistoryLimit.ts';
import type { HoleCursor, HolePosition } from '../HoleCursor.ts';
import type { Hole } from '../types.ts';
import { readArchiveDay } from './archive.ts';

/** About this many trades are given to the cursor at once, so a day is never held in memory. */
const PART = 20_000;
/** The archive of a day appears about 01:10 UTC the next day. */
const PUBLISHED_AFTER_MS = DAY + 70 * MINUTE;
/** From then on a missing archive is no longer just late. */
const LATE_AFTER_MS = DAY + 3 * HOUR;

/** The limit of a hole that needs the archive of a day, its last one, which does not exist yet. */
export function notPublished(dayTs: number, message: string) {
  const availableTs = dayTs + PUBLISHED_AFTER_MS;
  const time = isoTime(availableTs).slice(0, 16).replace('T', ' ');
  return new HistoryLimit(message, {
    limit: `no archive of ${isoDay(dayTs)} yet, it appears about ${time} UTC`,
    availableTs,
  });
}

/**
 * Batches of at least PART trades that end where a millisecond ends, the last one with the rest. Every part then
 * holds every trade of its own time, as HoleCursor expects of a source. Times in an archive never go backwards.
 */
async function* wholeMilliseconds(batches: AsyncIterable<Trade[]>): AsyncGenerator<Trade[]> {
  let pending: Trade[] = [];
  for await (const batch of batches) {
    for (const trade of batch) pending.push(trade);
    if (pending.length < PART) continue;
    const lastTs = pending.at(-1)!.ts;
    const cut = pending.findLastIndex((trade) => trade.ts !== lastTs) + 1;
    if (cut === 0) continue;
    yield pending.slice(0, cut);
    pending = pending.slice(cut);
  }
  if (pending.length) yield pending;
}

/** True when the hole starts after the part, so the part only has to be read past. */
const isBefore = ({ id, ts }: HolePosition, part: Trade[], toTs: number) =>
  id === undefined ? toTs <= ts : !part.some((trade) => trade.id === id);

/** Bybit daily archives of closed UTC days, read for holes. */
export class ArchiveDays {
  #files: ArchiveFiles;

  /**
   * The last trade of each day read in full, by symbol and day. A hole that starts with it starts at the next day,
   * and learning that would otherwise take reading the whole day again.
   */
  #lastIds = new Map<string, Trade['id']>();

  constructor(files: ArchiveFiles) {
    this.#files = files;
  }

  /** The same hole, starting at the next day when its first end is the last trade of a day read before. */
  skipReadDay(symbol: string, hole: Hole): Hole {
    const { after, before } = hole;
    if (!after || this.#lastIds.get(`${symbol} ${dayStart(after.ts)}`) !== after.id) return hole;
    return { after: undefined, fromTs: dayStart(after.ts) + DAY, before };
  }

  /**
   * Gives the cursor the trades of the day of its position, in batches. Throws when the day is not published or
   * does not have the trades the cursor needs. `endTs` is the end of the hole: all of it can be filled only when
   * the archive of its last day appears, as the latest trades may no longer reach back over a part in today.
   */
  async *take(cursor: HoleCursor, symbol: string, endTs: number): AsyncGenerator<Trade[]> {
    const dayTs = dayStart(cursor.position.ts);
    const parts = await readArchiveDay(this.#files, symbol, dayTs);
    if (!parts) {
      const message = `Bybit has not published the archive of ${symbol} for ${isoDay(dayTs)} yet`;
      throw Date.now() < dayTs + LATE_AFTER_MS
        ? notPublished(dayStart(endTs), message)
        : new Error(message);
    }

    let fromTs = dayTs;
    /** The part read last, given to the cursor once the next one shows where its time ends. */
    let held: Trade[] = [];
    for await (const part of wholeMilliseconds(parts)) {
      if (held.length) {
        const toTs = part[0]!.ts;
        if (!isBefore(cursor.position, held, toTs))
          yield* cursor.take({ trades: held, fromTs, toTs });
        if (cursor.isDone) return;
        fromTs = toTs;
      }
      held = part;
    }
    // The last part is always given: the cursor throws when the day lacks the trade of its position.
    yield* cursor.take({ trades: held, fromTs, toTs: dayTs + DAY });
    if (held.length) this.#lastIds.set(`${symbol} ${dayTs}`, held.at(-1)!.id);
  }
}
