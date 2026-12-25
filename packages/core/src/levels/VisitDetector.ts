import type { Side, Tick } from '../series/index.ts';
import { levelOf } from './levelOf.ts';

export interface Visit {
  level: number;
  ts: number;
  price: number;
  approach: Side;
}

/** Finds visits: price enters a bucket after being at least one step away from it. */
export class VisitDetector {
  #step: number;

  #level: number | undefined;

  /** Levels price has not yet moved one step away from. */
  #near = new Set<number>();

  constructor(step: number) {
    this.#step = step;
  }

  push(trade: Tick): Visit | undefined {
    const level = levelOf(trade.price, this.#step);
    const previous = this.#level;
    if (level === previous) return undefined;
    this.#level = level;
    for (const near of this.#near) if (Math.abs(near - level) >= 2) this.#near.delete(near);
    if (this.#near.has(level)) return undefined;
    this.#near.add(level);
    // The approach direction of the very first level is unknown.
    if (previous === undefined) return undefined;
    return { level, ts: trade.ts, price: trade.price, approach: level > previous ? 1 : -1 };
  }
}
