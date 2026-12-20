import { describe, expect, it } from 'vitest';
import {
	LevelCounter,
	LevelVolume,
	ReactionTracker,
	VisitDetector,
	type Side,
	type Trade,
	type Visit,
} from './index.ts';

const trade = (ts: number, price: number): Trade => ({ id: ts, ts, price, qty: 1, side: 1 });
const visit = (ts: number, approach: Side): Visit => ({ level: 0, ts, price: 1000, approach });

describe('VisitDetector', () => {
	const visits = (prices: number[]) => {
		const detector = new VisitDetector(10);
		return prices.flatMap((price, ts) => detector.push(trade(ts, price)) ?? []);
	};

	it('counts a new visit only after price moved a step away', () => {
		const found = visits([105, 112, 109, 111, 119, 120, 119, 130, 119]);
		expect(found.map((v) => [v.ts, v.level, v.approach])).toEqual([
			[1, 11, 1],
			// 109 and 111 stay near levels 10 and 11
			[5, 12, 1],
			[7, 13, 1], // two buckets above level 11
			[8, 11, -1],
		]);
	});

	it('puts an edge price into the upper bucket', () => {
		expect(new VisitDetector(0.1).levelOf(0.3)).toBe(3);
	});
});

describe('ReactionTracker', () => {
	const react = (approach: Side, trades: [number, number][], delayMs = 0) => {
		const tracker = new ReactionTracker(100, 60_000, delayMs);
		tracker.add(visit(0, approach));
		return trades.flatMap(([ts, price]) => tracker.push(trade(ts, price)));
	};

	it('finds which bound is reached first', () => {
		const down: [number, number][] = [
			[0, 1000],
			[5000, 991],
			[6000, 990],
			[7000, 1010],
		];
		expect(react(1, down)).toMatchObject([{ result: 'held', exitTs: 6000, exitPrice: 990 }]);
		expect(react(-1, down)).toMatchObject([{ result: 'broken', exitTs: 6000 }]);
		expect(react(1, down)[0]!.fadeBps).toBeCloseTo(100, 6);
	});

	it('ends without a reaction at the horizon, even at an unchanged price', () => {
		expect(
			react(1, [
				[0, 1000],
				[59_999, 1001],
				[60_000, 1001],
			]),
		).toMatchObject([{ result: 'none', exitTs: 60_000 }]);
	});

	it('enters after the delay', () => {
		const done = react(
			1,
			[
				[0, 1000],
				[999, 900],
				[1000, 1100],
				[2000, 1080],
			],
			1000,
		);
		expect(done).toMatchObject([{ entryTs: 1000, entryPrice: 1100, result: 'held' }]);
	});

	it('drops a case with a hole in the data', () => {
		expect(
			react(1, [
				[0, 1000],
				[80_000, 900],
			]),
		).toEqual([]);
	});
});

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
