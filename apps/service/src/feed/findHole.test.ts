import { DAY } from '@tapelog/core';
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

it('treats long holes before ranked series as permanent', () => {
	const later = segment(4, 800_000, 900_000);
	const last = segment(5, 1_300_000, 1_400_000);
	const segments = [second, later, last];
	expect(findHole(segments, { ...options, rankedTs: 810_000 })).toEqual({ left: later, right: last });
	expect(findHole(segments, { ...options, rankedTs: 1_310_000 })).toBeUndefined();
	// The last series before a hole becomes known 50 ms later, which can be after a very short hole.
	const near = segment(6, 200_030, 250_000);
	expect(findHole([first, near], { ...options, rankedTs: 200_050 })).toEqual({ left: first, right: near });
});

it('tries a hole of at most 5 min until 24 h after it are stored, but ranking does not wait for it', () => {
	const short = segment(4, 700_000, 800_000); // exactly 5 min after the second
	const long = segment(5, 1_100_001, 1_200_000);
	const fromSecond = { startTs: 300_000, rankedTs: null };
	const ranked = { ...fromSecond, rankedTs: 1_150_000 };
	expect(findHole([second, short, long], ranked)).toEqual({ left: second, right: short });
	expect(findHole([second, short, long], { ...ranked, isLongOnly: true })).toBeUndefined();
	expect(findHole([second, short, long], { ...fromSecond, isLongOnly: true })).toEqual({ left: short, right: long });
	const dayLater = segment(6, 1_200_000, 1_200_000 + DAY); // next to the one before, 24 h after both holes
	expect(findHole([second, short, long, dayLater], ranked)).toBeUndefined();
	// A missing start of the history is never short.
	expect(findHole([segment(7, 160_001, 200_000)], { ...options, isLongOnly: true })).toBeDefined();
});
