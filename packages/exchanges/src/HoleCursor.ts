import { isoTime, type Trade } from '@tapelog/core';
import type { Hole } from './types.ts';

const BATCH = 20_000;

/** How far a hole is filled. With an id, up to and including that trade. Without, every trade before ts. */
export type HolePosition = { id: Trade['id']; ts: number } | { id?: undefined; ts: number };

/**
 * Trades in the order of the exchange from fromTs up to toTs, not including toTs, and none outside that time.
 * Every trade of that time is there, except in the first millisecond when `isCut`.
 */
export interface TradeSource {
  trades: Iterable<Trade>;
  fromTs: number;
  toTs: number;
  isCut?: boolean;
}

/** The latest trades, oldest first. Trades in the millisecond of the oldest one may be cut off. */
export const recentTrades = (trades: Trade[]): TradeSource => ({
  trades,
  fromTs: trades[0]?.ts ?? Infinity,
  toTs: Infinity,
  isCut: true,
});

/** True when the latest trades, oldest first, have every trade after the position. Their oldest ms may be cut. */
export const reaches = (latest: Trade[], { id, ts }: HolePosition) =>
  id === undefined
    ? latest.length > 0 && latest[0]!.ts + 1 <= ts
    : latest.some((trade) => trade.id === id);

/** The trades of the source. Throws at a trade outside its time: it would be lost or taken twice. */
function* checked({ trades, fromTs, toTs }: TradeSource, name: string): Generator<Trade> {
  for (const trade of trades) {
    if (trade.ts < fromTs || trade.ts >= toTs) {
      throw new Error(
        `${name} gave trade ${trade.id} of ${isoTime(trade.ts)} outside ${isoTime(fromTs)}–${isoTime(toTs)}`,
      );
    }
    yield trade;
  }
}

/** The trades of the source after the position. Throws when the source does not have the trade of the position. */
function* following(
  trades: Iterable<Trade>,
  { id, ts }: HolePosition,
  name: string,
): Generator<Trade> {
  if (id === undefined) {
    for (const trade of trades) if (trade.ts >= ts) yield trade;
    return;
  }
  let isFound = false;
  for (const trade of trades) {
    if (isFound) yield trade;
    else isFound = trade.id === id;
  }
  if (!isFound) throw new Error(`${name} no longer has trade ${id}`);
}

/**
 * Fills a hole on an exchange whose ids are not ordered, so only the ids at both ends are known. The connector
 * gives it, one by one, sources that start at its position: an archive of a whole day, or the latest trades.
 * Several trades can share a millisecond, so the ends are found by id, and every trade in between is taken.
 */
export class HoleCursor {
  #name: string;

  #before: Hole['before'];

  #position: HolePosition;

  #isDone = false;

  /** The name of the exchange is used in errors. */
  constructor({ after, fromTs, before }: Hole, name: string) {
    this.#name = name;
    this.#before = before;
    this.#position = after ?? { ts: fromTs };
  }

  /** Where the next source has to start. */
  get position(): HolePosition {
    return this.#position;
  }

  /** True when the trade after the hole has been reached. */
  get isDone() {
    return this.#isDone;
  }

  /**
   * Gives the trades of the hole from the source in batches and moves the position. Throws when the source does
   * not start at the position, holds a trade outside its time, or should have the trade after the hole and does not.
   */
  *take(source: TradeSource): Generator<Trade[]> {
    const position = this.#position;
    const completeTs = source.isCut ? source.fromTs + 1 : source.fromTs;
    if (position.id === undefined && completeTs > position.ts) {
      throw new Error(`${this.#name} has no complete data since ${isoTime(position.ts)}`);
    }
    let batch: Trade[] = [];
    for (const trade of following(checked(source, this.#name), position, this.#name)) {
      if (trade.id === this.#before.id) {
        this.#isDone = true;
        break;
      }
      batch.push(trade);
      if (batch.length < BATCH) continue;
      yield batch;
      batch = [];
    }
    if (batch.length) yield batch;
    if (this.#isDone) return;
    if (this.#before.ts < source.toTs) {
      throw new Error(`${this.#name} has no trade ${this.#before.id} after the hole`);
    }
    this.#position = { ts: source.toTs };
  }
}
