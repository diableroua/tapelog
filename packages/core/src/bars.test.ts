import { describe, expect, it } from 'vitest';
import { Aggregator, aftermath, levelHistory, type Bar, type Side, type Trade } from './index.ts';

const trade = (ts: number, price: number, qty = 1, side: Side = 1): Trade => ({ id: ts, ts, price, qty, side });
const flat = (ts: number, price: number): Bar => ({ ts, open: price, high: price, low: price, close: price });

it('Aggregator builds bars and cells', () => {
	const aggregator = new Aggregator(10);
	for (const t of [
		trade(1000, 105),
		trade(1500, 99, 2, -1),
		trade(1999, 101),
		trade(2000, 102),
		trade(60_000, 103),
	]) {
		aggregator.push(t);
	}
	const { bars, cells } = aggregator.drain();
	expect(bars).toEqual([{ ts: 1000, open: 105, high: 105, low: 99, close: 101 }, flat(2000, 102), flat(60_000, 103)]);
	expect(cells).toEqual([
		{ minute: 0, level: 10, buyUsd: 105 + 101 + 102, sellUsd: 0, trades: 3 },
		{ minute: 0, level: 9, buyUsd: 0, sellUsd: 198, trades: 1 },
		{ minute: 60_000, level: 10, buyUsd: 103, sellUsd: 0, trades: 1 },
	]);
	expect(aggregator.drain()).toEqual({ bars: [], cells: [] });
});

describe('aftermath', () => {
	const series = { side: 1 as Side, knownTs: 10_500, priceBefore: 1000, lastPrice: 1010 };
	const bars = [
		flat(10_000, 1001),
		flat(11_000, 1008),
		flat(19_000, 1006),
		flat(20_000, 1),
		flat(30_000, 1005),
		flat(70_000, 1003),
	];

	it('uses only complete bars and stays unknown until the time comes', () => {
		// At 20.5 s the last complete bar is 19–20 s.
		expect(aftermath(series, bars, 20_499).retention).toEqual([null, null, null]);
		expect(aftermath(series, bars, 20_500).retention[0]).toBeCloseTo(60, 6);
		// No bar within 10 s before 70.5 s.
		expect(aftermath(series, bars, 400_000).retention.slice(1)).toEqual([null, null]);
	});

	it('finds the first second when half of the effect was lost', () => {
		const calm = bars.filter((b) => b.ts !== 20_000);
		expect(aftermath(series, calm, 30_999).revertedTs).toBe(null);
		expect(aftermath(series, calm, 31_000).revertedTs).toBe(31_000);
		expect(aftermath({ ...series, lastPrice: 1000 }, calm, 40_000).revertedTs).toBe(null);
	});
});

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
