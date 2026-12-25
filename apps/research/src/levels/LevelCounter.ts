/** Counts events per level and key within a lookback. Events must arrive in time order. */
export class LevelCounter {
  #times = new Map<string, number[]>();

  #maxMs: number;

  constructor(maxMs: number) {
    this.#maxMs = maxMs;
  }

  add(level: number, key: string, ts: number) {
    const id = `${level}:${key}`;
    const times = this.#times.get(id) ?? [];
    if (times.length && times[0]! <= ts - this.#maxMs) {
      times.splice(0, times.findLastIndex((t) => t <= ts - this.#maxMs) + 1);
    }
    times.push(ts);
    this.#times.set(id, times);
  }

  count(level: number, key: string, now: number, lookbackMs: number): number {
    const times = this.#times.get(`${level}:${key}`) ?? [];
    return times.length - 1 - times.findLastIndex((t) => t <= now - lookbackMs);
  }
}
