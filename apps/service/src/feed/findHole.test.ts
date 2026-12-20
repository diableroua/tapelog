import { expect, it } from 'vitest';
import type { Segment } from '../storage/index.ts';
import { findHole } from './findHole.ts';

const segment = (id: number, fromTs: number, toTs: number): Segment => ({ id, firstId: id, lastId: id, fromTs, toTs });
const options = { startTs: 100_000, rankedTs: null };
const [old, first, second] = [segment(1, 0, 50_000), segment(2, 130_000, 200_000), segment(3, 300_000, 400_000)];

it('finds the earliest hole since the start', () => {
	expect(findHole([], options)).toBeUndefined();
	expect(findHole([old, first], options)).toBeUndefined(); // starts within a minute, the old one does not matter
	expect(findHole([old, first, second], options)).toEqual({ left: first, right: second });
	expect(findHole([old, second], options)).toEqual({ left: undefined, right: second });
});

it('passes over failed holes, even between trades of one millisecond', () => {
	const touching = segment(4, 400_000, 500_000);
	const segments = [second, touching];
	expect(findHole(segments, { ...options, skipped: new Set([3]) })).toEqual({ left: second, right: touching });
	expect(findHole(segments, { ...options, skipped: new Set([3, 4]) })).toBeUndefined();
});

it('treats holes before ranked series as permanent', () => {
	const last = segment(4, 500_000, 600_000);
	const segments = [first, second, last];
	expect(findHole(segments, { ...options, rankedTs: 310_000 })).toEqual({ left: second, right: last });
	expect(findHole(segments, { ...options, rankedTs: 510_000 })).toBeUndefined();
	// The last series before a hole becomes known 50 ms later, which can be after a very short hole.
	const near = segment(5, 200_030, 250_000);
	expect(findHole([first, near], { ...options, rankedTs: 200_050 })).toEqual({ left: first, right: near });
});
