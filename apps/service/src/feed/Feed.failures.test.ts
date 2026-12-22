import { setImmediate, setTimeout as sleep } from 'node:timers/promises';
import { DAY } from '@tapelog/core';
import type { Exchange } from '@tapelog/exchanges';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openStorage, type Storage } from '../storage/index.ts';
import { market } from '../testing/market.ts';
import { storeAll } from '../testing/storeAll.ts';
import { afterShortPause, makeTrades } from '../testing/trades.ts';
import { Feed } from './Feed.ts';

/** Rare coincidences of errors, interruptions and steps of loading and ranking. */
vi.setConfig({ testTimeout: 60_000 });

const all = makeTrades(9.8);
/** Index of the first trade of a burst, so that no series is cut. */
const at = (day: number) => all.findIndex((t, i) => t.ts > day * DAY && t.ts - all[i - 1]!.ts > 500);

const exchange: Exchange = {
	name: 'Binance',
	type: 'usdm',
	listTickers: async () => [],
	openStream: () => () => {},
	async *loadHole(_, { after, before, fromTs }) {
		const to = Number(before.id) - 1000;
		const from = after ? Number(after.id) - 999 : all.findIndex((t) => t.ts >= fromTs);
		for (let i = from; i < to; i += 5000) yield all.slice(i, Math.min(i + 5000, to));
	},
};
const never: Exchange['loadHole'] = async function* () {
	await sleep(1e6, undefined, { ref: false });
};

function start(storage: Storage, loadHole = exchange.loadHole) {
	const feed = new Feed({ storage, market, exchange: { ...exchange, loadHole } });
	feed.isConnected = true;
	return feed;
}
/** The first trade comes after an interruption. */
const push = (feed: Feed, from: number, to: number) => {
	for (let i = from; i < to; i++) feed.push(all[i]!, i > from);
};
/**
 * Flushes like the service does until nothing is loading or ranked. The feed waits for nothing but its own
 * steps, so a turn of the event loop is enough between flushes: a 1 ms timer takes 15 ms on Windows.
 */
async function idle(feed: Feed) {
	for (let i = 0; i < 20 || feed.status().loadingTs !== null; i++) {
		feed.flush();
		await setImmediate();
	}
}
let nowMs = 0;
const passHours = (hours: number) => void (nowMs += hours * 3600_000);

/** Enough failed attempts to give up a hole. */
async function keepTrying(feed: Feed) {
	for (let i = 0; i < 6; i++) {
		passHours(0.6);
		await idle(feed);
	}
}

const countTrades = (storage: Storage) =>
	storage.bars.volumes(0, 0, 11 * DAY, 1).reduce((sum, row) => sum + row.trades, 0);
const ranked = (storage: Storage, from: number, to: number) =>
	storage.series
		.since(0, all[from]!.ts)
		.filter((row) => row.knownTs < all[to]!.ts && row.sizeRank !== null)
		.map((row) => `${row.knownTs}:${row.side}`);

beforeEach(() => {
	nowMs = 0;
	const realNow = Date.now.bind(Date);
	vi.spyOn(Date, 'now').mockImplementation(() => realNow() + nowMs);
	vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

let stored: Storage | undefined;
/**
 * All trades stored in one pass, built once: the tests only read it. Series known before the end of a shorter
 * recording are the same in it, as nothing is calculated from later trades.
 */
const onePass = () => (stored ??= storeAll(all));

/** The first series after a join is not recorded, which can shift a percentile a little. */
function expectAlmostAll(storage: Storage, from: number, to: number) {
	const reference = ranked(onePass(), from, to);
	const actual = new Set(ranked(storage, from, to));
	expect(reference.length).toBeGreaterThan(100);
	expect(reference.filter((key) => !actual.has(key)).length).toBeLessThanOrEqual(reference.length * 0.02);
}

it('loses nothing when saving fails between two steps of ranking', async () => {
	const storage = openStorage(':memory:');
	const feed = start(storage);
	const [a, b, end] = [8.05, 9, 9.1].map(at) as [number, number, number];
	const { ranks } = storage;
	const next = ranks.next.bind(ranks);
	let hasFailed = false;
	vi.spyOn(ranks, 'next').mockImplementation((...args) => {
		if (!hasFailed) {
			hasFailed = true;
			// Runs right after this step.
			queueMicrotask(() => {
				expect(ranks.firstUnrankedTs(0)).not.toBeNull();
				for (let i = b; i < b + 200; i++) feed.push(all[i]!, true);
				vi.spyOn(storage, 'save').mockImplementationOnce(() => {
					throw new Error('database is locked');
				});
				feed.flush();
				expect(feed.status().error).toContain('database is locked');
			});
		}
		return next(...args);
	});
	push(feed, a, b);
	await idle(feed);
	expect(hasFailed).toBe(true);
	for (let i = b + 200; i < end; i++) feed.push(all[i]!, true);
	await idle(feed);
	expect(storage.segments.list(0)).toHaveLength(1);
	expect(countTrades(storage)).toBe(end); // every trade before end
});

it('sees an interruption that happens just when loading ends', async () => {
	const storage = openStorage(':memory:');
	const [a, b, c, end] = [8.3, 8.6, 8.61, 8.9].map(at) as [number, number, number, number];
	let isFirst = true;
	const feed: Feed = start(storage, async function* (instrument, hole) {
		yield* exchange.loadHole(instrument, hole);
		if (isFirst) feed.push(all[c]!, false);
		isFirst = false;
	});
	push(feed, a, b);
	await idle(feed);
	for (let i = c + 1; i < end; i++) feed.push(all[i]!, true);
	await idle(feed);
	expect(storage.segments.list(0)).toHaveLength(1);
	expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
	expectAlmostAll(storage, a, b);
});

it('does not give up a hole after one error, even when 24 h after it are loaded', async () => {
	const storage = openStorage(':memory:');
	const [a, b, c, end] = [8.01, 8.02, 9.5, 9.6].map(at) as [number, number, number, number];
	const before = start(storage, never);
	push(before, a, b);
	before.close();
	let asked = 0;
	const feed = start(storage, (instrument, hole) => {
		if (++asked === 1) throw new Error('503');
		return exchange.loadHole(instrument, hole);
	});
	// Settling the loaded series is work too: idle() and the interface must see it.
	const firstUnsettledTs = storage.series.firstUnsettledTs.bind(storage.series);
	const busy: (number | null)[] = [];
	vi.spyOn(storage.series, 'firstUnsettledTs').mockImplementation((id) => {
		busy.push(feed.status().loadingTs);
		return firstUnsettledTs(id);
	});
	push(feed, c, end);
	await idle(feed);
	expect(feed.status().error).toContain('503');
	expect(busy.length).toBeGreaterThan(0);
	expect(busy).not.toContain(null);
	expect(storage.segments.list(0)).toHaveLength(1);
	expect(storage.ranks.lastRankedTs(0)).toBeNull();
	passHours(0.1);
	await idle(feed);
	expect(feed.status()).toMatchObject({ error: null, loaded: [{ fromTs: DAY }] });
	expect(countTrades(storage)).toBe(all.slice(0, end).filter((t) => t.ts >= DAY).length);
	expectAlmostAll(storage, at(2.1), at(3));
});

it('does not give up a hole without a connection', async () => {
	const storage = openStorage(':memory:');
	const feed = start(storage, () => {
		throw new Error('offline');
	});
	push(feed, at(8.1), at(9.2));
	await idle(feed);
	feed.isConnected = false;
	await keepTrying(feed);
	expect(feed.status().error).toContain('offline');
	expect(storage.ranks.lastRankedTs(0)).toBeNull();
	feed.isConnected = true;
	passHours(1);
	await idle(feed);
	expect(feed.status().error).toBeNull();
	expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
});

it('ranks a loaded hole that follows a very short recording', async () => {
	const storage = openStorage(':memory:');
	const [one, c, end] = [8.2, 8.6, 8.7].map(at) as [number, number, number];
	const before = start(storage, never);
	push(before, one, one + 1);
	before.close();
	let asked = 0;
	const feed = start(storage, (instrument, hole) => {
		if (++asked === 1) throw new Error('503');
		return exchange.loadHole(instrument, hole);
	});
	push(feed, c, end);
	await idle(feed);
	passHours(0.1);
	await idle(feed);
	expect(storage.segments.list(0)).toHaveLength(1);
	expectAlmostAll(storage, one, c);
});

it('ranks series before a permanent hole against their own 24 h', async () => {
	const storage = openStorage(':memory:');
	const [a, b, c, end] = [8.2, 8.5, 8.6, 9.7].map(at) as [number, number, number, number];
	let failures = 0;
	const feed = start(storage, (instrument, hole) => {
		if (hole.after) {
			failures++;
			throw new Error('no archive');
		}
		return exchange.loadHole(instrument, hole);
	});
	push(feed, a, b);
	push(feed, c, end);
	await idle(feed);
	passHours(2);
	while (failures < 2) await idle(feed);
	await idle(feed);
	expect(storage.ranks.firstUnrankedTs(0)).not.toBeNull(); // failed only twice, the time may have passed in sleep
	await keepTrying(feed);
	expect(storage.segments.list(0)).toHaveLength(2);
	expectAlmostAll(storage, a, b);
	const warm = storage.series.since(0, all[c]!.ts).filter((row) => row.knownTs < all[c]!.ts + DAY);
	expect(warm.length).toBeGreaterThan(100);
	expect(warm.every((row) => row.sizeRank === null)).toBe(true);
	expect(storage.series.since(0, all[c]!.ts + DAY + 10_000).every((row) => row.sizeRank !== null)).toBe(true);
});

it('settles the last series before a long interruption', async () => {
	const storage = openStorage(':memory:');
	const feed = start(storage);
	// The ranker would drop a small series, and the last one is what matters here.
	let last = at(8.25);
	const reference = new Map(
		onePass()
			.series.since(0, 0)
			.map((row) => [row.knownTs, row]),
	);
	while (!reference.has(all[last - 1]!.ts + 50)) {
		last = all.findIndex((t, i) => i > last && t.ts - all[i - 1]!.ts > 500);
	}
	push(feed, at(8.2), last);
	await idle(feed);
	push(
		feed,
		all.findIndex((t) => t.ts > all[last - 1]!.ts + 900_000),
		at(8.4),
	);
	await idle(feed);
	const knownTs = all[last - 1]!.ts + 50;
	const { ret10, ret60, ret300, revertedTs } = reference.get(knownTs)!;
	expect(ret60).not.toBeNull();
	const row = storage.series.since(0, knownTs).find((series) => series.knownTs === knownTs);
	expect(row).toMatchObject({ ret10, ret60, ret300, revertedTs });
});

it('tries again at once after an interruption', async () => {
	let asked = 0;
	const feed = start(openStorage(':memory:'), () => {
		asked++;
		throw new Error('no connection');
	});
	push(feed, at(9), at(9.01));
	await idle(feed);
	expect(asked).toBe(1);
	push(feed, at(9.02), at(9.03));
	await idle(feed);
	expect(asked).toBeGreaterThan(1);
});

it('settles history again when that failed once', async () => {
	const storage = openStorage(':memory:');
	const feed = start(storage);
	vi.spyOn(storage.series, 'firstUnsettledTs').mockImplementationOnce(() => {
		throw new Error('database is locked');
	});
	push(feed, at(9), at(9.1));
	await idle(feed);
	expect(feed.status().error).toContain('database is locked');
	passHours(0.1);
	await idle(feed);
	expect(feed.status().error).toBeNull();
});

it('does not give up a hole before 24 h after it are stored, but settles what it can', async () => {
	const storage = openStorage(':memory:');
	const [a, b, c, end] = [8.2, 8.5, 8.51, 8.9].map(at) as [number, number, number, number];
	const feed = start(storage, (instrument, hole) => {
		if (!hole.after) throw new Error('no archive');
		return exchange.loadHole(instrument, hole);
	});
	push(feed, a, b);
	push(feed, c, end);
	await idle(feed);
	expect(storage.segments.list(0)).toHaveLength(1);
	const loaded = storage.series.since(0, all[b]!.ts).filter((row) => row.knownTs < all[c]!.ts);
	expect(loaded.length).toBeGreaterThan(100);
	expect(loaded.filter((row) => row.ret300 === null).length).toBeLessThan(5);
	await keepTrying(feed);
	expect(storage.ranks.lastRankedTs(0)).toBeNull();
});

/** A feed whose loader fails for the hole after trade `b - 1` until `canFill` is set. */
function withShortHole(storage: Storage, b: number) {
	const state = { asked: 0, canFill: false };
	const feed = start(storage, (instrument, hole) => {
		if (Number(hole.after?.id) === all[b - 1]!.id) {
			state.asked++;
			if (!state.canFill) throw new Error('no trades');
		}
		return exchange.loadHole(instrument, hole);
	});
	return { feed, state };
}
const isRanked = (storage: Storage, fromTs: number, toTs: number) => {
	const rows = storage.series.since(0, fromTs).filter((row) => row.knownTs < toTs);
	expect(rows.length).toBeGreaterThan(0);
	return rows.every((row) => row.sizeRank !== null);
};

it('waits for a short hole for 3 attempts, then ranks across it and keeps trying it', async () => {
	const storage = openStorage(':memory:');
	const [a, b, end] = [8.2, 8.5, 8.7].map(at) as [number, number, number];
	const c = afterShortPause(all, b);
	const { feed, state } = withShortHole(storage, b);
	push(feed, a, b);
	push(feed, c, end);
	await idle(feed);
	expect(state.asked).toBe(1);
	expect(feed.status().error).toBeNull(); // a short hole is not an error
	expect(storage.ranks.firstUnrankedTs(0)).not.toBeNull();
	passHours(0.1);
	await idle(feed);
	expect(state.asked).toBe(2);
	expect(storage.ranks.firstUnrankedTs(0)).not.toBeNull();
	passHours(0.1);
	await idle(feed);
	expect(state.asked).toBe(3);
	// No new warm-up: the series right after the hole are ranked.
	expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
	expect(storage.segments.list(0)).toHaveLength(2);
	expect(isRanked(storage, all[c]!.ts, all[c]!.ts + 3600_000)).toBe(true);
	expectAlmostAll(storage, c, end);
	expect(feed.status().error).toBeNull();
	passHours(1);
	await idle(feed);
	expect(state.asked).toBe(4);
});

it('fills a short hole that failed once before ranking goes past it', async () => {
	const storage = openStorage(':memory:');
	const [a, b, end] = [8.2, 8.5, 8.6].map(at) as [number, number, number];
	const c = afterShortPause(all, b);
	const { feed, state } = withShortHole(storage, b);
	push(feed, a, b);
	push(feed, c, end);
	await idle(feed);
	state.canFill = true;
	passHours(0.1);
	await idle(feed);
	expect(storage.segments.list(0)).toHaveLength(1);
	expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
	expectAlmostAll(storage, a, end);
});

it('ranks after a short hole filled late as it would after a restart', async () => {
	const [a, b, mid, end] = [8.2, 8.5, 8.6, 8.8].map(at) as [number, number, number, number];
	const c = afterShortPause(all, b);
	/** Ranks across the hole, then fills it. */
	async function fillLate(storage: Storage) {
		const { feed, state } = withShortHole(storage, b);
		push(feed, a, b);
		push(feed, c, mid);
		for (let i = 0; i < 3; i++) {
			passHours(0.1);
			await idle(feed);
		}
		expect(storage.ranks.firstUnrankedTs(0)).toBeNull();
		state.canFill = true;
		passHours(1);
		await idle(feed);
		expect(storage.segments.list(0)).toHaveLength(1);
		expect(isRanked(storage, all[b - 1]!.ts, all[c]!.ts)).toBe(true);
		return feed;
	}
	const ranksAfter = (storage: Storage) =>
		storage.series
			.since(0, all[mid]!.ts)
			.map((row) => [row.knownTs, row.side, row.sizeRank, row.efficiency, row.label].join());

	const continued = openStorage(':memory:');
	const feed = await fillLate(continued);
	for (let i = mid; i < end; i++) feed.push(all[i]!, true);
	await idle(feed);
	const expected = ranksAfter(continued);
	continued.close();

	const restarted = openStorage(':memory:');
	(await fillLate(restarted)).close();
	const after = start(restarted);
	for (let i = mid; i < end; i++) after.push(all[i]!, true);
	await idle(after);
	expect(expected.length).toBeGreaterThan(100);
	expect(ranksAfter(restarted)).toEqual(expected);
});

it('gives up trying a short hole when 24 h after it are stored', async () => {
	const storage = openStorage(':memory:');
	const [a, b, mid, end] = [8.2, 8.5, 8.6, 9.6].map(at) as [number, number, number, number];
	const c = afterShortPause(all, b);
	const { feed, state } = withShortHole(storage, b);
	push(feed, a, b);
	push(feed, c, mid);
	await keepTrying(feed);
	expect(state.asked).toBeGreaterThan(3);
	for (let i = mid; i < end; i++) feed.push(all[i]!, true);
	passHours(1);
	await idle(feed);
	const tried = state.asked;
	await keepTrying(feed);
	expect(state.asked).toBe(tried);
	expect(feed.status().error).toBeNull();
	expect(storage.segments.list(0)).toHaveLength(2);
	expect(isRanked(storage, all[c]!.ts, all[end - 1]!.ts)).toBe(true);
});
