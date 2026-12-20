import { expect, it } from 'vitest';
import type { Segment } from '../storage/index.ts';
import { findHole } from './findHole.ts';

const segment = (id: number, fromTs: number, toTs: number): Segment => ({ id, firstId: id, lastId: id, fromTs, toTs });

it('finds the earliest hole since the start', () => {
	const [old, first, second] = [segment(1, 0, 50_000), segment(2, 130_000, 200_000), segment(3, 300_000, 400_000)];
	expect(findHole([], 100_000)).toBeUndefined();
	expect(findHole([old, first], 100_000)).toBeUndefined(); // starts within a minute, the old one does not matter
	expect(findHole([old, first, second], 100_000)).toEqual({ left: first, right: second });
	expect(findHole([old, second], 100_000)).toEqual({ left: undefined, right: second });
});
