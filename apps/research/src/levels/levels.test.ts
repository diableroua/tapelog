import { expect, it } from 'vitest';
import { LevelCounter } from './LevelCounter.ts';
import { LevelVolume } from './LevelVolume.ts';

it('LevelCounter counts only events inside the lookback', () => {
  const counter = new LevelCounter(1000);
  for (const ts of [0, 500, 900, 1400]) counter.add(7, 'held', ts);
  expect(counter.count(7, 'held', 1400, 1000)).toBe(3);
  expect(counter.count(7, 'held', 1400, 500)).toBe(1);
  expect(counter.count(7, 'broken', 1400, 1000)).toBe(0);
  expect(counter.count(8, 'held', 1400, 1000)).toBe(0);
});

it('LevelVolume ranks a level among levels of the lookback', () => {
  const hour = 3600_000;
  const volume = new LevelVolume(3 * hour);
  volume.add(1, 0, 100);
  volume.add(2, hour, 10);
  volume.add(3, 2 * hour, 20);
  volume.add(2, 2 * hour, 15);
  expect(volume.rank(2, 2 * hour, 2 * hour)).toBe(50); // 25 against 20
  expect(volume.rank(2, 2 * hour, 3 * hour)).toBeCloseTo(100 / 3); // 100, 25, 20
  expect(volume.rank(9, 2 * hour, 3 * hour)).toBe(0);
  volume.add(3, 3 * hour, 1);
  expect(volume.rank(1, 3 * hour, 3 * hour)).toBe(0); // hour 0 has expired
});
