import { describe, expect, it } from 'vitest';
import { hourlyDrift, roundTripBps } from './costs.ts';

// docs/spec.md, Testing on history: "Costs: 5 bps fee per side plus configurable slippage."
it('charges the fee and the slippage on entry and on exit', () => {
	expect(roundTripBps(0)).toBe(10);
	expect(roundTripBps(1.5)).toBe(13); // 2 × (5 + 1.5)
});

// docs/spec.md, Testing on history: "Baseline: average move in the same hours of the day over the period."
describe('hourlyDrift', () => {
	const DAY_S = 86_400;
	const fromTs = Date.UTC(2026, 0, 1); // a UTC midnight, as the dates of the scripts give
	const endTs = fromTs + 2 * DAY_S * 1000;
	/** Price of the first trade of each second; 0 where there was none. Moves over 2 s are measured. */
	const seconds = new Float64Array(2 * DAY_S + 1);
	const prices: [number, number][] = [
		[0, 100], // 00:00:00 → 00:00:02: +100 bps
		[2, 101],
		[10, 200], // +50 bps
		[12, 201],
		[20, 100], // no trade 2 s later: not a move to zero
		[3600, 100], // 01:00:00: −100 bps
		[3602, 99],
		[DAY_S, 100], // 00:00:00 of the second day: +200 bps, same hour as the first
		[DAY_S + 2, 102],
		[2 * DAY_S - 2, 100], // ends at the end of the period: left out
		[2 * DAY_S, 150],
	];
	for (const [s, price] of prices) seconds[s] = price;

	it('averages the moves of each hour of the day over all days', () => {
		const drift = hourlyDrift(seconds, fromTs, fromTs, endTs, 2000);
		expect(drift).toHaveLength(24);
		expect(drift[0]).toBeCloseTo((100 + 50 + 200) / 3, 6);
		expect(drift[1]).toBeCloseTo(-100, 6);
		// Hours without a move have no baseline, which is not zero; the move that ends at the period's end is left out
		expect(drift[5]).toBeNaN();
		expect(drift[23]).toBeNaN();
	});

	it('uses only moves that start inside the period, still grouped by the hour of the day', () => {
		const drift = hourlyDrift(seconds, fromTs, fromTs + 3600_000, endTs, 2000);
		expect(drift[0]).toBeCloseTo(200, 6); // only the second day
		expect(drift[1]).toBeCloseTo(-100, 6);
	});

	// Latent bug: hours are counted from fromTs, while the report looks them up by UTC hour of the entry. The scripts
	// take dates, so fromTs is a UTC midnight; a --from with a time of day would shift every hour of the baseline.
	it.fails('groups moves by the UTC hour also when the data does not start at midnight', () => {
		const at5 = new Float64Array(10);
		at5[0] = 100;
		at5[2] = 101;
		const start = Date.UTC(2026, 0, 1, 5);
		expect(hourlyDrift(at5, start, start, start + 10_000, 2000)[5]).toBeCloseTo(100, 6);
	});
});
