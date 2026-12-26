import { describe, expect, it } from 'vitest';
import { random } from '../random.ts';
import { EFFECT_BINS, effectBin } from './bins.ts';
import { RollingRank } from './RollingRank.ts';

describe('RollingRank', () => {
  it('matches a direct count', () => {
    const next = random(7);
    const ranks = new RollingRank(50, 1000);
    const all: { ts: number; bin: number }[] = [];
    for (let ts = 0; ts < 20_000; ts += 10) {
      const bin = Math.floor(next() * 50);
      const window = all.filter((x) => x.ts > ts - 1000);
      const below = window.filter((x) => x.bin < bin).length;
      const equal = window.filter((x) => x.bin === bin).length;
      const expected = window.length ? (100 * (below + equal / 2)) / window.length : undefined;
      expect(ranks.rank(ts, bin)).toBe(expected);
      ranks.add(ts, bin);
      all.push({ ts, bin });
    }
  });

  // The effect bins span −100 to +100 bps (bins.ts). Values: at 0 ms 150 bps, then 0, 99.99, 250 and −5.
  it('counts values above the last bin in the last bin', () => {
    const ranks = new RollingRank(EFFECT_BINS, 1000);
    ranks.add(0, effectBin(150));
    ranks.add(500, effectBin(0));
    ranks.add(600, effectBin(99.99));
    ranks.add(700, effectBin(250));
    ranks.add(800, effectBin(-5));
    // 100, 150, 250 and 300 bps are one value: three below it and two equal, (3 + 2 / 2) of 5.
    expect(ranks.rank(900, effectBin(100))).toBe(80);
    expect(ranks.rank(900, effectBin(300))).toBe(80);
    expect(ranks.rank(900, effectBin(99.99))).toBe(50); // two below and itself, 2.5 of 5
    // 150 bps expired: 3.5 of 4. Then only −5 is left, below the strongest.
    expect(ranks.rank(1000, effectBin(300))).toBe(87.5);
    expect(ranks.rank(1700, effectBin(300))).toBe(100);
  });

  // The same values with the sign changed. Without the lower limit the tree update never ends.
  it('counts values below the first bin in the first bin', () => {
    const ranks = new RollingRank(EFFECT_BINS, 1000);
    ranks.add(0, effectBin(-150));
    ranks.add(500, effectBin(0));
    ranks.add(600, effectBin(-99.99));
    ranks.add(700, effectBin(-250));
    ranks.add(800, effectBin(5));
    // −100, −150, −250 and −300 bps are one value: none below it and two equal, 2 / 2 of 5.
    expect(ranks.rank(900, effectBin(-100))).toBe(20);
    expect(ranks.rank(900, effectBin(-300))).toBe(20);
    expect(ranks.rank(900, effectBin(-99.99))).toBe(50); // two below and itself, 2.5 of 5
    // −150 bps expired: 0.5 of 4. Then only 5 is left, above the weakest.
    expect(ranks.rank(1000, effectBin(-300))).toBe(12.5);
    expect(ranks.rank(1700, effectBin(-300))).toBe(0);
  });
});
