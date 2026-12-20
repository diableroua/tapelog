import { setTimeout as sleep } from 'node:timers/promises';
import type { Trade } from '@tapelog/core';
import type { Exchange } from '@tapelog/exchanges';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openStorage, type Storage } from '../storage/index.ts';
import { market } from '../testing/market.ts';
import { makeTrades } from '../testing/trades.ts';
import { storeAll } from '../testing/storeAll.ts';
import { Feed } from './Feed.ts';

/** History starts 8 days before the last day, so day 8 is the first that is only live. */
const all = makeTrades(8.4);
const end = all.at(-1)!.ts;
/** Index of the first trade of a burst, so that no series is cut. */
const burstAt = (share: number) => all.findIndex((t, i) => i > all.length * share && t.ts - all[i - 1]!.ts > 500);

const exchange: Exchange = {
	name: 'Test',
	listTickers: async () => [],
	openStream: () => () => {},
	readDay: async () => undefined,
	async *loadHole(_, { after, before }) {
		const from = after ? Number(after.id) + 1 - 1000 : 0;
		const to = Number(before.id) - 1000;
		for (let i = from; i < to; i += 5000) yield all.slice(i, Math.min(i + 5000, to));
	},
};

const send = (feed: Feed, from: number, to: number) => {
	for (let i = from; i < to; i++) {
		feed.push(all[i]!, i > from);
		if (i % 50 === 0) feed.flush();
	}
	feed.flush();
};
const resume = (feed: Feed, from: number, to: number) => {
	for (let i = from; i < to; i++) feed.push(all[i]!, true);
	feed.flush();
};
/** Waits until history is complete and all series have ranks. */
const ready = (storage: Storage) =>
	vi.waitFor(() => {
		expect(storage.segments.list(0)).toMatchObject([{ fromTs: 0 }]);
		expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
	}, 20_000);

const dump = (storage: Storage) => ({
	segments: storage.segments.list(0).map(({ firstId, lastId, toTs }) => ({ firstId, lastId, toTs })),
	bars: storage.bars.range(0, 0, end + 1),
	volumes: storage.bars
		.volumes(0, 0, end + 60_000, 1)
		.map((v) => [v.level, v.buyUsd.toFixed(2), v.sellUsd.toFixed(2), v.trades]),
});
const settledSeries = (storage: Storage, joins: Trade[]) =>
	storage.series
		.since(0, 0)
		.filter((s) => s.knownTs < end - 400_000 && joins.every((t) => Math.abs(s.startTs - t.ts) > 500))
		.map(({ sizeRank, efficiency, ...row }) =>
			JSON.stringify({ ...row, sizeRank: Math.round(sizeRank!), hasEfficiency: efficiency !== null }),
		);

let expected: Storage;
beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

it('gives the same data as one pass when the stream starts late and breaks', { timeout: 60_000 }, async () => {
	expected = storeAll(all);
	const storage = openStorage(':memory:');
	const feed = new Feed({ storage, market, exchange });
	const [a, b, c, d] = [0.962, 0.97, 0.975, 0.98].map(burstAt) as [number, number, number, number];
	send(feed, a, b);
	expect(storage.series.since(0, 0).every((s) => s.sizeRank === null)).toBe(true);
	await ready(storage);
	resume(feed, b, c);
	expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
	send(feed, d, all.length); // trades from c to d were missed
	await ready(storage);
	feed.flush();

	expect(dump(storage)).toEqual(dump(expected));
	// The first series after a join has no price before it and is not recorded, which can shift a percentile a little.
	const joins = [all[a]!, all[d]!];
	const [actual, reference] = [settledSeries(storage, joins), settledSeries(expected, joins)];
	const known = new Set(reference);
	expect(reference.length).toBeGreaterThan(500);
	expect(reference.some((s) => s.includes('"pushed"') && !s.includes('"revertedTs":null'))).toBe(true);
	expect(actual.filter((s) => !known.has(s)).length).toBeLessThanOrEqual(reference.length * 0.01);
	expect(Math.abs(actual.length - reference.length)).toBeLessThanOrEqual(3);
});

it('loses nothing when saving fails for a while', { timeout: 60_000 }, async () => {
	const storage = openStorage(':memory:');
	const feed = new Feed({ storage, market, exchange });
	const [a, b, c] = [0.97, 0.98, 0.985].map(burstAt) as [number, number, number];
	send(feed, a, b);
	await ready(storage);
	const save = vi.spyOn(storage, 'save').mockImplementation(() => {
		throw new Error('disk is full');
	});
	resume(feed, b, c);
	expect(feed.status().error).toBe('Cannot save data: disk is full');
	save.mockRestore();
	resume(feed, c, all.length);
	expect(feed.status().error).toBeNull();
	await ready(storage);
	expect(dump(storage)).toEqual(dump(storeAll(all)));
});

it('reports a failed load and tries again later', { timeout: 60_000 }, async () => {
	const loadHole = vi.fn(exchange.loadHole).mockImplementationOnce(() => {
		throw new Error('no connection');
	});
	const storage = openStorage(':memory:');
	const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
	send(feed, burstAt(0.99), all.length);
	await vi.waitFor(() => expect(feed.status().error).toBe('Cannot load history: no connection'));
	feed.flush();
	await sleep(20);
	expect(loadHole).toHaveBeenCalledTimes(1);
	const now = Date.now();
	vi.spyOn(Date, 'now').mockImplementation(() => now + 31_000);
	feed.flush();
	await ready(storage);
	expect(feed.status()).toMatchObject({ error: null, loadingTs: null });
});

it('does not ask again for history older than the first trade of a ticker', { timeout: 60_000 }, async () => {
	const loadHole = vi.fn(exchange.loadHole);
	const storage = openStorage(':memory:');
	const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
	const listed = all.slice(burstAt(0.9)).map((trade, i) => ({ ...trade, id: 1000 + i }));
	loadHole.mockImplementation(async function* (_, { before }) {
		yield listed.slice(0, Number(before.id) - 1000);
	});
	const start = Math.floor(listed.length / 2);
	for (const trade of listed.slice(start)) feed.push(trade, trade.id !== 1000 + start);
	feed.flush();
	await ready(storage);
	expect(loadHole).toHaveBeenCalledTimes(1);
	expect(storage.segments.list(0)).toMatchObject([{ firstId: 1000, fromTs: 0 }]);
	expect(storage.bars.range(0, 0, end)[0]!.ts).toBeGreaterThan(0.85 * end);
});

it('accepts that nothing was traded before the live stream', async () => {
	const loadHole = vi.fn(async function* () {});
	const storage = openStorage(':memory:');
	const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
	send(feed, burstAt(0.99), all.length);
	await ready(storage);
	expect(loadHole).toHaveBeenCalledTimes(1);
	expect(feed.status()).toMatchObject({ error: null, loaded: [{ fromTs: 0 }] });
});

it('saves nothing after it is closed', async () => {
	const storage = openStorage(':memory:');
	const feed = new Feed({ storage, market, exchange });
	send(feed, burstAt(0.99), all.length);
	expect(feed.status().loadingTs).not.toBeNull();
	feed.close();
	const stored = dump(storage);
	await sleep(100);
	expect(dump(storage)).toEqual(stored);
	expect(feed.status()).toMatchObject({ loadingTs: null, error: null });
});

it('loads nothing before the first trade', () => {
	const feed = new Feed({ storage: openStorage(':memory:'), market, exchange });
	expect(feed.flush()).toEqual([]);
	expect(feed.status()).toMatchObject({ lastTs: null, price: null, loadingTs: null, loaded: [] });
});
