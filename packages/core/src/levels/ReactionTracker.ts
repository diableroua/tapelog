import { MAX_LAG_MS } from '../params.ts';
import { toBps, type Tick } from '../series/index.ts';
import type { Visit } from './VisitDetector.ts';

export type Result = 'held' | 'broken' | 'none';

export interface Reaction<T> {
  visit: T;
  result: Result;
  entryTs: number;
  entryPrice: number;
  exitTs: number;
  exitPrice: number;
  /** Move against the approach, before costs. */
  fadeBps: number;
}

interface Active<T> {
  visit: T;
  ts: number;
  price: number;
  xBps: number;
}

/**
 * Prices strictly between which a reaction entered at `price` cannot reach X either way, whatever its approach.
 * The bounds are narrowed by a billionth of the price: rounding in toBps is many orders of magnitude smaller,
 * so a price inside them never gives |fadeBps| >= X. With X <= 0 the range is empty.
 */
const quietRange = (price: number, xBps: number) => ({
  below: price * (1 - xBps / 10_000) * (1 + 1e-9),
  above: price * (1 + xBps / 10_000) * (1 - 1e-9),
});

/**
 * X at the entry price: the chosen size, but at least one step. Shortened by a billionth of itself: a move of exactly
 * X must reach it despite the rounding in toBps, which is many orders of magnitude smaller.
 */
const reactionBps = (step: number, xBps: number, price: number) =>
  Math.max(xBps, (step / price) * 10_000) * (1 - 1e-9);

/** undefined while neither X nor the horizon is reached. */
function resultOf(fadeBps: number, xBps: number, lateMs: number): Result | undefined {
  if (lateMs >= 0) return 'none';
  if (fadeBps >= xBps) return 'held';
  return fadeBps <= -xBps ? 'broken' : undefined;
}

/**
 * Which comes first from the entry price: X against the approach, X along it, or the horizon.
 * X is `xBps`, but never less than one step at the entry price: a smaller move can stay inside the level.
 */
export class ReactionTracker<T extends Visit> {
  #waiting: T[] = [];

  #active: Active<T>[] = [];

  #step: number;

  #xBps: number;

  #horizonMs: number;

  #delayMs: number;

  #maxLagMs: number;

  #lastPrice: number | undefined;

  /** The narrowest quiet range of the active reactions: inside it only the horizon can end one. */
  #quiet = { below: -Infinity, above: Infinity };

  constructor(step: number, xBps: number, horizonMs: number, delayMs = 0, maxLagMs = MAX_LAG_MS) {
    this.#step = step;
    this.#xBps = xBps;
    this.#horizonMs = horizonMs;
    this.#delayMs = delayMs;
    this.#maxLagMs = maxLagMs;
  }

  add(visit: T) {
    this.#waiting.push(visit);
  }

  /**
   * A reaction is dropped when the first trade after its horizon comes more than maxLagMs late.
   * A hole inside the horizon is not noticed here: the caller must start over after it.
   */
  push(trade: Tick): Reaction<T>[] {
    const done: Reaction<T>[] = [];
    const expired = this.#active.length > 0 && this.#active[0]!.ts + this.#horizonMs <= trade.ts;
    const mayReachX = trade.price <= this.#quiet.below || trade.price >= this.#quiet.above;
    // Checking every active reaction at every price is what makes long periods slow.
    if (expired || (trade.price !== this.#lastPrice && mayReachX)) {
      this.#active = this.#active.filter(({ visit, ts, price, xBps }) => {
        const lateMs = trade.ts - ts - this.#horizonMs;
        if (lateMs > this.#maxLagMs) return false;
        const fadeBps = toBps(price, trade.price, visit.approach === 1 ? -1 : 1);
        const result = resultOf(fadeBps, xBps, lateMs);
        if (!result) return true;
        done.push({
          visit,
          result,
          entryTs: ts,
          entryPrice: price,
          exitTs: trade.ts,
          exitPrice: trade.price,
          fadeBps,
        });
        return false;
      });
      this.#quiet = { below: -Infinity, above: Infinity };
      for (const active of this.#active) this.#narrowQuiet(active);
    }
    this.#lastPrice = trade.price;
    while (this.#waiting.length && this.#waiting[0]!.ts + this.#delayMs <= trade.ts) {
      const visit = this.#waiting.shift()!;
      if (trade.ts - visit.ts - this.#delayMs > this.#maxLagMs) continue;
      const xBps = reactionBps(this.#step, this.#xBps, trade.price);
      const active = { visit, ts: trade.ts, price: trade.price, xBps };
      this.#active.push(active);
      this.#narrowQuiet(active);
    }
    return done;
  }

  #narrowQuiet({ price, xBps }: Active<T>) {
    const { below, above } = quietRange(price, xBps);
    this.#quiet = {
      below: Math.max(this.#quiet.below, below),
      above: Math.min(this.#quiet.above, above),
    };
  }
}
