import { HOUR } from '@tapelog/core';

/** Volume per level in hourly chunks: the lookback is rounded to whole hours. */
export class LevelVolume {
  #hours = new Map<number, Map<number, number>>();

  #maxHours: number;

  constructor(maxMs: number) {
    this.#maxHours = maxMs / HOUR;
  }

  add(level: number, ts: number, usd: number) {
    const hour = Math.floor(ts / HOUR);
    let levels = this.#hours.get(hour);
    if (!levels) {
      levels = new Map();
      this.#hours.set(hour, levels);
      for (const old of this.#hours.keys())
        if (old <= hour - this.#maxHours) this.#hours.delete(old);
    }
    levels.set(level, (levels.get(level) ?? 0) + usd);
  }

  /** Share of levels traded in the lookback with less volume than this one, 0–100. */
  rank(level: number, now: number, lookbackMs: number): number {
    const totals = new Map<number, number>();
    const hour = Math.floor(now / HOUR);
    for (let h = hour - lookbackMs / HOUR + 1; h <= hour; h++) {
      for (const [l, usd] of this.#hours.get(h) ?? []) totals.set(l, (totals.get(l) ?? 0) + usd);
    }
    const own = totals.get(level);
    if (own === undefined) return 0;
    let below = 0;
    for (const usd of totals.values()) if (usd < own) below++;
    return (100 * below) / totals.size;
  }
}
