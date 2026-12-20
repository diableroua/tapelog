import { toBps, type Side, type Trade } from './series.ts';

export type Outcome<T> = {
  event: T;
  horizonMs: number;
  entryTs: number;
  entryPrice: number;
  exitTs: number;
  exitPrice: number;
  /** Price move in the direction of side, before costs. */
  retBps: number;
};

type Signal = { knownTs: number; side: Side };
type Entry<T> = { event: T; ts: number; price: number };

/** Enters and exits at the first trade after the target time. Events must arrive in time order. */
export class OutcomeTracker<T extends Signal> {
  #waiting: T[] = [];
  #entries: { horizonMs: number; queue: Entry<T>[] }[];
  #delayMs: number;
  #maxLagMs: number;

  constructor(delayMs: number, horizonsMs: number[], maxLagMs = 10_000) {
    this.#delayMs = delayMs;
    this.#entries = horizonsMs.map((horizonMs) => ({ horizonMs, queue: [] }));
    this.#maxLagMs = maxLagMs;
  }

  add(event: T) {
    this.#waiting.push(event);
  }

  /** Skips cases with no trade for longer than maxLagMs: the data has a hole. */
  push(trade: Trade): Outcome<T>[] {
    const done: Outcome<T>[] = [];
    for (const { horizonMs, queue } of this.#entries) {
      while (queue.length && queue[0]!.ts + horizonMs <= trade.ts) {
        const { event, ts, price } = queue.shift()!;
        if (trade.ts - ts - horizonMs > this.#maxLagMs) continue;
        const retBps = toBps(price, trade.price, event.side);
        done.push({
          event,
          horizonMs,
          entryTs: ts,
          entryPrice: price,
          exitTs: trade.ts,
          exitPrice: trade.price,
          retBps,
        });
      }
    }
    while (this.#waiting.length && this.#waiting[0]!.knownTs + this.#delayMs <= trade.ts) {
      const event = this.#waiting.shift()!;
      if (trade.ts - event.knownTs - this.#delayMs > this.#maxLagMs) continue;
      for (const { queue } of this.#entries) queue.push({ event, ts: trade.ts, price: trade.price });
    }
    return done;
  }
}

/** Keeps the first case of each group overlapping in time. */
export function dropOverlaps<T extends { entryTs: number; exitTs: number }>(sorted: T[]): T[] {
  let busyUntil = -Infinity;
  return sorted.filter((o) => {
    if (o.entryTs < busyUntil) return false;
    busyUntil = o.exitTs;
    return true;
  });
}
