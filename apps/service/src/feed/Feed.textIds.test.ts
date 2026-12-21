import { DAY, MINUTE, type Trade } from '@tapelog/core';
import { HoleCursor, RecentIds, recentTrades, type Exchange, type HolePosition } from '@tapelog/exchanges';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openStorage, type Storage } from '../storage/index.ts';
import { dumpStored, settledSeries } from '../testing/compare.ts';
import { market } from '../testing/market.ts';
import { storeAll } from '../testing/storeAll.ts';
import { makeTrades } from '../testing/trades.ts';
import { Feed } from './Feed.ts';

/**
 * An exchange whose trade ids are text and not ordered, like Bybit: gaps are known only from reconnections, and
 * holes are filled from day archives and a list of the latest trades through HoleCursor.
 */

// Multiplying by an odd number is a bijection modulo 2^32, so the ids stay unique.
const all: Trade[] = makeTrades(8.4).map((trade, i) => ({ ...trade, id: ((i * 2654435761) % 2 ** 32).toString(36) }));
const end = all.at(-1)!.ts;
/** Day 8 is today, so its archive is not published. */
const TODAY = 8;
const days = Array.from({ length: TODAY }, (_, day) => all.filter((t) => Math.floor(t.ts / DAY) === day));
/** The latest trades start a little before midnight. */
const latest = all.filter((t) => t.ts >= TODAY * DAY - 10 * MINUTE);

const sourceAt = ({ ts }: HolePosition) => {
	const day = Math.floor(ts / DAY);
	return day < TODAY ? { trades: days[day]!, fromTs: day * DAY, toTs: (day + 1) * DAY } : recentTrades(latest);
};

const exchange: Exchange = {
	name: 'Test',
	listTickers: async () => [],
	openStream: () => () => {},
	readDay: async () => undefined,
	async *loadHole(_, hole) {
		const cursor = new HoleCursor(hole, 'Test');
		while (!cursor.isDone) yield* cursor.take(sourceAt(cursor.position));
	},
};

/** Index of the first trade of a burst, so that no series is cut. */
const burstAt = (share: number) => all.findIndex((t, i) => i > all.length * share && t.ts - all[i - 1]!.ts > 500);

/** A stream connection that starts with a snapshot of the trades before `from`, as Bybit and Hyperliquid send. */
function stream(feed: Feed, recent: RecentIds, from: number, to: number, snapshot = 0) {
	recent.reconnect();
	for (let i = from - snapshot; i < to; i++) {
		recent.push(all[i]!);
		if (i % 50 === 0) feed.flush();
	}
	feed.flush();
}
/** Flushes like the service does until history is complete and all series are ranked and settled. */
const ready = (storage: Storage, feed: Feed) =>
	vi.waitFor(() => {
		feed.flush();
		expect(storage.segments.list(0)).toMatchObject([{ fromTs: 0 }]);
		expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
		expect(feed.status().loadingTs).toBeNull();
	}, 20_000);

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

it('gives the same data as one pass with unordered text ids', { timeout: 60_000 }, async () => {
	const storage = openStorage(':memory:');
	const feed = new Feed({ storage, market, exchange });
	const passed: Trade[] = [];
	const recent = new RecentIds((trade, isNext) => {
		if (!isNext) passed.push(trade);
		feed.push(trade, isNext);
	});
	const [a, b, c, d] = [0.962, 0.97, 0.975, 0.98].map(burstAt) as [number, number, number, number];
	// The history before a starts at midnight of day 0 and comes from day archives, then from the latest trades.
	stream(feed, recent, a, b);
	await ready(storage, feed);
	// A reconnection without loss: the snapshot repeats trades already passed on.
	stream(feed, recent, b, c, 30);
	// Trades from c to d were missed; the snapshot brings back the last 10 of them.
	stream(feed, recent, d, all.length, 10);
	await ready(storage, feed);
	feed.flush();

	expect(passed.map((t) => t.id)).toEqual([all[a]!.id, all[b]!.id, all[d - 10]!.id]);
	expect(dumpStored(storage, end)).toEqual(dumpStored(storeAll(all), end));
	const [actual, reference] = [storage, storeAll(all)].map((source) => settledSeries(source, passed, end)) as [
		string[],
		string[],
	];
	const known = new Set(reference);
	expect(reference.length).toBeGreaterThan(500);
	expect(actual.filter((s) => !known.has(s)).length).toBeLessThanOrEqual(reference.length * 0.01);
	expect(Math.abs(actual.length - reference.length)).toBeLessThanOrEqual(3);
});
