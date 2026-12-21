import { DAY, type Trade } from '@tapelog/core';
import { expect, it, vi } from 'vitest';
import { HoleWriter } from '../feed/HoleWriter.ts';
import { Ingest } from '../feed/Ingest.ts';
import { openStorage, type Storage } from '../storage/index.ts';
import { market } from '../testing/market.ts';
import { BarCache } from './BarCache.ts';

/** Trades at the given times, with prices that differ from trade to trade. */
const trades = (firstId: number, times: number[]): Trade[] =>
	times.map((ts, i) => ({ id: firstId + i, ts, price: 50_000 + ((firstId + i) % 7) * 10, qty: 1, side: 1 }));

/** The bars of each part of the period. */
const barsOf = (cache: BarCache, fromTs: number, toTs: number) => cache.parts(0, fromTs, toTs).map((part) => [...part]);

/** Bars as a cache that has never seen the database before would give them. */
const fresh = (storage: Storage, fromTs: number, toTs: number) => barsOf(new BarCache(storage), fromTs, toTs);

/** A live segment from 0 s and one second of trades a second for 10 s. */
function liveMarket() {
	const storage = openStorage(':memory:');
	const live = new Ingest({ storage, market });
	for (const trade of trades(1, [0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 9100])) live.push(trade);
	live.commit();
	return { storage, live };
}

it('gives the same bars as a fresh read while live trades extend the last second and add new ones', () => {
	const { storage, live } = liveMarket();
	const cache = new BarCache(storage);
	expect(barsOf(cache, 0, 60_000)).toEqual(fresh(storage, 0, 60_000));
	expect(barsOf(cache, 0, 60_000)[0]!.at(-1)).toEqual({
		ts: 9000,
		open: 50_030,
		high: 50_040,
		low: 50_030,
		close: 50_040,
	});

	// More trades in the last stored second change its bar; then new seconds come.
	for (const trade of trades(100, [9500, 9600, 10_000, 11_000])) live.push(trade);
	live.commit();
	const parts = barsOf(cache, 2000, 60_000);
	expect(parts).toEqual(fresh(storage, 2000, 60_000));
	expect(parts[0]!.find((bar) => bar.ts === 9000)).toEqual({
		ts: 9000,
		open: 50_030,
		high: 50_040,
		low: 50_020,
		close: 50_030,
	});
	expect(parts[0]!.at(-1)!.ts).toBe(11_000);
});

it('reads only the seconds from the last cached one when the period is polled', () => {
	const { storage, live } = liveMarket();
	const cache = new BarCache(storage);
	barsOf(cache, 0, 60_000);
	for (const trade of trades(100, [10_000, 11_000])) live.push(trade);
	live.commit();
	const range = vi.spyOn(storage.bars, 'range');
	barsOf(cache, 1000, 60_000);
	expect(range.mock.calls).toEqual([[0, 9000, Number.MAX_SAFE_INTEGER]]);
});

it('reads everything again when a hole is filled after the bars were kept', () => {
	const storage = openStorage(':memory:');
	const before = new Ingest({ storage, market });
	for (const trade of trades(1, [0, 1000, 2000])) before.push(trade);
	before.commit(true);
	const live = new Ingest({ storage, market });
	for (const trade of trades(50, [6000, 7000, 8000])) live.push(trade);
	live.commit();
	const cache = new BarCache(storage);
	expect(barsOf(cache, 0, 60_000).map((part) => part.map((bar) => bar.ts))).toEqual([
		[0, 1000, 2000],
		[6000, 7000, 8000],
	]);

	// As HistoryLoader fills it: the trades continue the left segment, which is then joined to the right one.
	const [left, right] = storage.segments.list(0);
	const writer = new HoleWriter({ storage, market, hole: { left, right: right! }, fromTs: 2000, isRanking: false });
	writer.add(trades(4, [3000, 4000, 5000, 6000]));
	storage.segments.join(writer.finish()!, right!.id);
	live.push(trades(53, [9000])[0]!);
	live.commit();

	const parts = barsOf(cache, 0, 60_000);
	expect(parts).toEqual(fresh(storage, 0, 60_000));
	expect(parts.map((part) => part.map((bar) => bar.ts))).toEqual([
		[0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000],
	]);
});

it('reads everything again when a hole commit adds trades to the last second of an earlier segment', () => {
	const storage = openStorage(':memory:');
	const before = new Ingest({ storage, market });
	for (const trade of trades(1, [0, 1000, 2000])) before.push(trade);
	before.commit(true);
	const live = new Ingest({ storage, market });
	for (const trade of trades(50, [6000, 7000, 8000])) live.push(trade);
	live.commit();
	const cache = new BarCache(storage);
	barsOf(cache, 0, 60_000);

	// Later trades of the left segment's last millisecond: its lastId and last bar change, its toTs does not.
	const [left, right] = storage.segments.list(0);
	const writer = new HoleWriter({ storage, market, hole: { left, right: right! }, fromTs: 2000, isRanking: false });
	writer.add(trades(4, [2000]));
	writer.finish();
	expect(storage.segments.list(0)[0]).toMatchObject({ toTs: left!.toTs, lastId: 4 });

	const parts = barsOf(cache, 0, 60_000);
	expect(parts).toEqual(fresh(storage, 0, 60_000));
	expect(parts[0]!.at(-1)).toMatchObject({ ts: 2000, close: 50_040 });
});

it('reads a longer period again and drops seconds before a later start', () => {
	const { storage } = liveMarket();
	const cache = new BarCache(storage);
	expect(barsOf(cache, 5000, 60_000)).toEqual(fresh(storage, 5000, 60_000));
	expect(barsOf(cache, 0, 60_000)).toEqual(fresh(storage, 0, 60_000));
	expect(barsOf(cache, 7000, 60_000)).toEqual(fresh(storage, 7000, 60_000));
});

it('reads a period that ends before the latest data without keeping it', () => {
	const { storage } = liveMarket();
	const cache = new BarCache(storage);
	expect(barsOf(cache, 1000, 4000).map((part) => part.map((bar) => bar.ts))).toEqual([[1000, 2000, 3000]]);
	const range = vi.spyOn(storage.bars, 'range');
	barsOf(cache, 1000, 60_000);
	expect(range).toHaveBeenCalledWith(0, 1000, Number.MAX_SAFE_INTEGER);
});

it('reads a period longer than a week each time', () => {
	const { storage } = liveMarket();
	const cache = new BarCache(storage);
	const range = vi.spyOn(storage.bars, 'range');
	const fromTs = 9000 - 9 * DAY;
	expect(barsOf(cache, fromTs, 60_000)).toEqual(barsOf(cache, fromTs, 60_000));
	expect(range.mock.calls).toEqual([
		[0, fromTs, 60_000],
		[0, fromTs, 60_000],
	]);
});

it('forgets the markets no longer shown', () => {
	const { storage } = liveMarket();
	const cache = new BarCache(storage);
	barsOf(cache, 0, 60_000);
	cache.keepOnly([1]);
	const range = vi.spyOn(storage.bars, 'range');
	barsOf(cache, 0, 60_000);
	expect(range).toHaveBeenCalledWith(0, 0, Number.MAX_SAFE_INTEGER);
});
