import { DAY } from '@tapelog/core';
import { expect, it } from 'vitest';
import { openStorage, type Segment } from '../storage/index.ts';
import { hasFullWindow, warmupFrom } from './MarketRanker.ts';

const segment = (id: number, fromTs: number, toTs: number): Segment => ({ id, firstId: id, lastId: id, fromTs, toTs });

it('continues the warm-up across short holes and starts it again after longer ones', () => {
	const storage = openStorage(':memory:'); // without bars a segment is covered from its start
	const segments = [
		segment(1, 0, 1000),
		segment(2, 301_000, 400_000), // exactly 5 min later
		segment(3, 700_001, 800_000), // 1 ms more
		segment(4, 1_100_000, 700_000 + DAY), // 5 min, but with the one before more than 5 min in 24 h
	];
	expect(segments.map((_, i) => warmupFrom(storage, 0, segments, i))).toEqual([0, 0, 700_001, 1_100_000]);
	expect(hasFullWindow(storage, 0, segments)).toBe(false);
	expect(hasFullWindow(storage, 0, segments.slice(0, 2))).toBe(false);
	expect(hasFullWindow(storage, 0, [...segments.slice(0, 2), segment(5, 400_000, DAY)])).toBe(true);
});
