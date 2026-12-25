import { random } from '@tapelog/core';

export const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

export function median(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** 95% interval of the mean. Resamples whole blocks because cases inside a block are dependent. */
export function blockBootstrap(blocks: number[][], samples = 2000, seed = 1): [number, number] {
  const next = random(seed);
  const sums = blocks.map((block) => ({ sum: block.reduce((a, b) => a + b, 0), n: block.length }));
  const means = Array.from({ length: samples }, () => {
    let sum = 0;
    let n = 0;
    for (let i = 0; i < sums.length; i++) {
      const block = sums[Math.floor(next() * sums.length)]!;
      sum += block.sum;
      n += block.n;
    }
    return sum / n;
  }).sort((a, b) => a - b);
  return [means[Math.floor(samples * 0.025)]!, means[Math.ceil(samples * 0.975) - 1]!];
}
