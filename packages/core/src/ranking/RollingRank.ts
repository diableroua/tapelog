/** Percentile of a value among values of the past window. Values are rounded to bins. */
export class RollingRank {
  #tree: Int32Array;

  #counts: Int32Array;

  #queue: { ts: number; bin: number }[] = [];

  #head = 0;

  #windowMs: number;

  constructor(bins: number, windowMs: number) {
    this.#tree = new Int32Array(bins + 1);
    this.#counts = new Int32Array(bins);
    this.#windowMs = windowMs;
  }

  /** 0–100, equal values count as half. undefined when the window is empty. */
  rank(ts: number, bin: number): number | undefined {
    this.#expire(ts);
    const total = this.#queue.length - this.#head;
    if (total === 0) return undefined;
    let below = 0;
    for (let i = this.#clamp(bin); i > 0; i -= i & -i) below += this.#tree[i]!;
    return (100 * (below + this.#counts[this.#clamp(bin)]! / 2)) / total;
  }

  add(ts: number, bin: number) {
    const clamped = this.#clamp(bin);
    this.#queue.push({ ts, bin: clamped });
    this.#update(clamped, 1);
  }

  #clamp(bin: number) {
    return Math.min(Math.max(bin, 0), this.#counts.length - 1);
  }

  #update(bin: number, delta: number) {
    this.#counts[bin]! += delta;
    for (let i = bin + 1; i < this.#tree.length; i += i & -i) this.#tree[i]! += delta;
  }

  #expire(ts: number) {
    while (this.#head < this.#queue.length && this.#queue[this.#head]!.ts <= ts - this.#windowMs) {
      this.#update(this.#queue[this.#head++]!.bin, -1);
    }
    if (this.#head > 100_000) {
      this.#queue = this.#queue.slice(this.#head);
      this.#head = 0;
    }
  }
}
