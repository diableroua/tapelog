import { describe, expect, it } from 'vitest';
import { random } from '../random.ts';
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
});
