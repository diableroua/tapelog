import { expect, it } from 'vitest';
import type { Bar } from '../bars/types.ts';
import { levelHistory } from './levelHistory.ts';

const flat = (ts: number, price: number): Bar => ({ ts, open: price, high: price, low: price, close: price });

it('levelHistory finds visits and reactions', () => {
	const bars = [flat(0, 1005), flat(1000, 1011), flat(2000, 1025), flat(3000, 1014)];
	const { visits, reactions } = levelHistory([bars], 10, 100, 60_000);
	expect(visits.map((v) => [v.ts, v.level, v.approach])).toEqual([
		[1000, 101, 1],
		[2000, 102, 1],
	]);
	expect([...reactions.values()].map((r) => [r.visit.level, r.result])).toEqual([
		[101, 'broken'],
		[102, 'held'],
	]);
});

it('levelHistory carries nothing over a hole', () => {
	const before = [flat(0, 1005), flat(1000, 1011)];
	const after = [flat(1_800_000, 1000), flat(1_801_000, 1011)];
	const whole = levelHistory([[...before, ...after]], 10, 100, 3600_000);
	expect([...whole.reactions.values()].map((r) => r.result)).toEqual(['held']);
	const { visits, reactions } = levelHistory([before, after], 10, 100, 3600_000);
	// 1000 after the hole is not a visit: where price came from is unknown.
	expect(visits.map((v) => v.ts)).toEqual([1000, 1_801_000]);
	expect(reactions.size).toBe(0);
});
