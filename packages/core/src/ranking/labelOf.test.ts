import { describe, expect, it } from 'vitest';
import { labelOf } from './labelOf.ts';

// docs/spec.md, Labels: only at or above the 99th size percentile; pushed: efficiency ≥ 80 and effect > 0;
// absorbed: efficiency ≤ 20. Each boundary is checked on both sides.
const label = (sizeRank: number, efficiency: number | undefined, effectBps: number) =>
  labelOf({ sizeRank, efficiency, sizeClass: 2 }, effectBps);

describe('labelOf', () => {
  it('labels pushed from efficiency 80 with a positive effect', () => {
    expect(label(99.5, 79.9, 5)).toBe(undefined);
    expect(label(99.5, 80, 5)).toBe('pushed');
    expect(label(99.5, 80.1, 5)).toBe('pushed');
  });

  it('does not label pushed without a positive effect', () => {
    expect(label(99.5, 95, 0)).toBe(undefined);
    expect(label(99.5, 95, -0.1)).toBe(undefined);
    expect(label(99.5, 95, 0.1)).toBe('pushed');
  });

  it('labels absorbed up to efficiency 20, whatever the sign of the effect', () => {
    expect(label(99.5, 19.9, -3)).toBe('absorbed');
    expect(label(99.5, 20, 0)).toBe('absorbed');
    expect(label(99.5, 20, 3)).toBe('absorbed');
    expect(label(99.5, 20.1, 0)).toBe(undefined);
  });

  it('labels only series at or above the 99th size percentile', () => {
    expect(label(98.9, 95, 5)).toBe(undefined);
    expect(label(98.9, 5, 0)).toBe(undefined);
    expect(label(99, 95, 5)).toBe('pushed');
    expect(label(99, 5, 0)).toBe('absorbed');
  });
});
