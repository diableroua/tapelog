import { random, type Trade } from '@tapelog/core';
import { expect, it } from 'vitest';
import { MARKETS } from './api.ts';
import { Ingest, MarketRanker, rankPending, settle } from './ingest.ts';
import { levelDetail, levelRows, withMoves } from './queries.ts';
import { Storage } from './storage.ts';

const DAY = 86_400_000;
const market = MARKETS[0]!;

/** Bursts of trades a few seconds apart over three days. */
function trades(): Trade[] {
	const next = random(5);
	const result: Trade[] = [];
	let ts = 0;
	let price = 50_000;
	while (ts < 3 * DAY) {
		ts += 1000 + Math.floor(next() * 8000);
		const side = next() > 0.5 ? 1 : -1;
		for (let i = Math.floor(next() * 4); i >= 0; i--) {
			ts += Math.floor(next() * 30);
			price += (side * Math.round(next() * 40)) / 10 - (price - 50_000) / 2000;
			price = Math.round(price * 10) / 10;
			result.push({ id: 1000 + result.length, ts, price, qty: next() ** 6 * 5, side });
		}
	}
	return result;
}

const all = trades();
const end = all.at(-1)!.ts;
const dump = (storage: Storage) => ({
	segments: storage.segments(0),
	bars: storage.bars(0, 0, end + 1),
	volumes: storage
		.volumes(0, 0, end + 60_000, 1)
		.map((v) => [v.level, v.buyUsd.toFixed(3), v.sellUsd.toFixed(3), v.trades]),
	series: storage.seriesSince(0, 0),
});

function inOnePass(): Storage {
	const storage = new Storage(':memory:');
	const ingest = new Ingest(storage, market, new MarketRanker(0));
	for (const trade of all) ingest.push(trade);
	ingest.commit(true);
	settle(storage, 0, 0, end);
	return storage;
}

it('gives the same data in one pass and when history is filled behind live trades', () => {
	const expected = dump(inOnePass());

	const storage = new Storage(':memory:');
	// Start the live part at a burst, so that no series is cut.
	const cut = all.findIndex((t, i) => i > all.length * 0.8 && t.ts - all[i - 1]!.ts > 500);
	const live = new Ingest(storage, market);
	const past = new Ingest(storage, market, new MarketRanker(0));
	const save = (ingest: Ingest, trade: Trade, every: number, final: boolean) => {
		ingest.push(trade);
		if (trade.id % every === 0 || final) ingest.commit(final);
	};
	const half = Math.floor((cut + all.length) / 2);
	for (let i = cut; i < half; i++) save(live, all[i]!, 7, false);
	settle(storage, 0, 0, all[half]!.ts);
	expect(storage.seriesSince(0, 0).every((s) => s.sizeRank === null)).toBe(true);
	for (let i = 0; i < cut; i++) save(past, all[i]!, 1000, i === cut - 1);
	live.commit();
	live.ranker = rankPending(storage, 0);
	for (let i = half; i < all.length; i++) save(live, all[i]!, 5, i === all.length - 1);
	settle(storage, 0, 0, end);

	const actual = dump(storage);
	expect(actual.segments).toEqual([{ fromId: 1000, toId: 999 + all.length, fromTs: all[0]!.ts, toTs: end }]);
	expect(actual.bars).toEqual(expected.bars);
	expect(actual.volumes).toEqual(expected.volumes);
	// The first live series has no price before it and is not recorded.
	const join = all[cut]!.ts;
	const apart = (rows: typeof actual.series) => rows.filter((s) => s.startTs < join || s.startTs > join + 200);
	expect(expected.series.length).toBeGreaterThan(500);
	expect(expected.series.some((s) => s.label === 'pushed' && s.revertedTs)).toBe(true);
	const near = (rows: typeof actual.series) =>
		apart(rows).map(({ sizeRank, efficiency, ...row }) => ({
			...row,
			sizeRank: Math.round(sizeRank!),
			hasEfficiency: efficiency !== null,
		}));
	const [a, b] = [near(actual.series), near(expected.series)];
	const known = new Set(b.map((row) => JSON.stringify(row)));
	// That one missing series can shift percentiles at a threshold.
	expect(a.filter((row) => !known.has(JSON.stringify(row))).length).toBeLessThanOrEqual(b.length * 0.01);
	expect(Math.abs(a.length - b.length)).toBeLessThanOrEqual(2);
});

it('levels keep all volume and count visits', () => {
	const storage = inOnePass();
	const query = { fromTs: 0, toTs: end + 60_000, step: 50, xBps: 20, horizonMs: 3600_000 };
	const rows = levelRows(storage, market, query);
	const usd = all.reduce((sum, t) => sum + t.price * t.qty, 0);
	expect(rows.reduce((sum, r) => sum + r.buyUsd + r.sellUsd, 0)).toBeCloseTo(usd, 0);
	expect(rows.reduce((sum, r) => sum + r.trades, 0)).toBe(all.length);
	expect(rows.some((r) => r.held > 0 && r.broken > 0 && r.largest)).toBe(true);
	expect(rows.every((r) => Number.isInteger(r.level) && r.price === r.level * 50)).toBe(true);
	const level = rows.find((r) => r.visits > 2 && r.largest)!;
	const detail = levelDetail(storage, market, level.level, query);
	expect(detail.visits).toHaveLength(level.visits);
	expect(detail.series[0]!.usd).toBe(level.largest!.usd);
});

it('a mark enters one second later and exits after the horizon', () => {
	const storage = new Storage(':memory:');
	const ingest = new Ingest(storage, market, new MarketRanker(0));
	[
		[0, 100],
		[1500, 200],
		[2000, 1000],
		[301_000, 1],
		[302_000, 990],
	].forEach(([ts, price], id) => ingest.push({ id, ts: ts!, price: price!, qty: 1, side: 1 }));
	ingest.commit(true);
	const { moves } = withMoves(storage, { id: 1, market: 0, ts: 500, price: 100, direction: -1 });
	expect(moves[0]).toBeCloseTo(100, 6);
	expect(moves.slice(1)).toEqual([null, null]);
});
