import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { lockDatabase } from './lockDatabase.ts';
import { MIGRATIONS } from './migrations.ts';
import { openStorage } from './Storage.ts';

function withFile(test: (path: string) => void) {
	const dir = mkdtempSync(join(tmpdir(), 'tapelog-'));
	try {
		test(join(dir, 'test.db'));
	} finally {
		rmSync(dir, { recursive: true });
	}
}

it('upgrades a database made before versions were counted', () =>
	withFile((path) => {
		const old = new DatabaseSync(path);
		old.exec(`CREATE TABLE segments (
      market INTEGER, fromId INTEGER, toId INTEGER, fromTs INTEGER, toTs INTEGER, PRIMARY KEY (market, fromId)
    ) WITHOUT ROWID; INSERT INTO segments VALUES (0, 10, 20, 100, 200), (0, 30, 40, 300, 400)`);
		old.close();
		for (let i = 0; i < 2; i++) {
			const storage = openStorage(path);
			expect(storage.segments.list(0)).toEqual([
				{ id: 1, firstId: 10, lastId: 20, fromTs: 100, toTs: 200 },
				{ id: 2, firstId: 30, lastId: 40, fromTs: 300, toTs: 400 },
			]);
			storage.close();
		}
	}));

it('opens a database read-only without changing its schema', () =>
	withFile((path) => {
		makeVersion3(path, `(2, 'Binance', 'coinm', 'BTCUSD_PERP', 100, 0.1, 10)`);
		const reader = openStorage(path, { isReadOnly: true });
		expect(reader.segments.list(0)).toEqual([]);
		expect(() => reader.segments.add(0, { firstId: 1, lastId: 1, fromTs: 0, toTs: 0 })).toThrow(/readonly/);
		reader.close();
		const db = new DatabaseSync(path);
		expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: 3 });
		db.close();
	}));

/** A database left by the version that recorded only Binance, holding the given extra tickers. */
function makeVersion3(path: string, values: string) {
	const old = new DatabaseSync(path);
	for (const migration of MIGRATIONS.slice(0, 3)) old.exec(migration);
	old.exec(`INSERT INTO markets (id, exchange, type, symbol, contractUsd, tickSize, baseStep) VALUES ${values};
    PRAGMA user_version = 3`);
	old.close();
}

it('gives the tickers of a version 3 database their coin and keeps contract sizes', () =>
	withFile((path) => {
		makeVersion3(path, `(2, 'Binance', 'coinm', 'BTCUSD_PERP', 100, 0.1, 10)`);
		const storage = openStorage(path);
		const fields = ['id', 'exchange', 'type', 'symbol', 'base', 'contractSize', 'tickSize', 'baseStep'] as const;
		expect(storage.markets.list().map((market) => fields.map((field) => market[field]))).toEqual([
			[0, 'Binance', 'usdm', 'BTCUSDT', 'BTC', null, 0.1, 10],
			[1, 'Binance', 'usdm', 'ETHUSDT', 'ETH', null, 0.01, 0.5],
			[2, 'Binance', 'coinm', 'BTCUSD_PERP', 'BTC', 100, 0.1, 10],
		]);
		storage.close();
	}));

it('finds the coin behind every dollar quote of a version 3 database', () =>
	withFile((path) => {
		const symbols = ['BTCFDUSD', 'ETHUSDC', 'SOLUSD1', 'ETHUSD_270326', '1000PEPEUSDT', 'USDCUSDT'];
		makeVersion3(path, symbols.map((symbol, i) => `(${i + 2}, 'Binance', 'spot', '${symbol}', null, 1, 1)`).join());
		const storage = openStorage(path);
		const bases = storage.markets.list().map((market) => market.base);
		expect(bases).toEqual(['BTC', 'ETH', 'BTC', 'ETH', 'SOL', 'ETH', '1000PEPE', 'USDC']);
		storage.close();
	}));

it('updates the coin of a ticker added again', () => {
	const { markets, close } = openStorage(':memory:');
	const ticker = { exchange: 'Binance', type: 'usdm' as const, symbol: 'BTCUSDT', contractSize: null };
	const id = markets.add({ ...ticker, base: 'XBT', tickSize: 0.5, baseStep: 50 });
	expect(id).toBe(0);
	expect(markets.list()[0]).toMatchObject({ base: 'XBT', tickSize: 0.5, baseStep: 10 });
	close();
});

it('refuses a database of a newer version', () =>
	withFile((path) => {
		const newer = new DatabaseSync(path);
		newer.exec('PRAGMA user_version = 999');
		newer.close();
		expect(() => openStorage(path)).toThrow('newer version');
	}));

it('extends and joins segments with text ids', () => {
	const { segments, close } = openStorage(':memory:');
	const left = segments.add(0, { firstId: 'a', lastId: 'b', fromTs: 1, toTs: 2 });
	const right = segments.add(0, { firstId: 'x', lastId: 'y', fromTs: 5, toTs: 6 });
	segments.extend(left, 'w', 4);
	segments.join(left, right);
	expect(segments.list(0)).toEqual([{ id: right, firstId: 'a', lastId: 'y', fromTs: 1, toTs: 6 }]);
	close();
});

it('splits a segment between two of its trades, the earlier part keeping the id', () => {
	const { segments, close } = openStorage(':memory:');
	const id = segments.add(0, { firstId: 'a', lastId: 'z', fromTs: 1, toTs: 9 });
	// Both ends of the hole in one millisecond: the earlier part still comes first.
	const laterId = segments.split(0, segments.list(0)[0]!, { id: 'b', ts: 4 }, { id: 'd', ts: 4 });
	expect(segments.list(0)).toEqual([
		{ id, firstId: 'a', lastId: 'b', fromTs: 1, toTs: 4 },
		{ id: laterId, firstId: 'd', lastId: 'z', fromTs: 4, toTs: 9 },
	]);
	close();
});

it('saves a batch completely or not at all', () => {
	const storage = openStorage(':memory:');
	const bar = { ts: 0, open: 1, high: 1, low: 1, close: 1 };
	const trades = { firstId: 1, lastId: 2, fromTs: 0, toTs: 5 };
	const broken = { knownTs: 1, side: 1 as const, size: {} as number, effect: 1, sizeClass: null };
	expect(() => storage.save(0, { trades, bars: [bar], cells: [], series: [], ranks: [broken] }, undefined)).toThrow();
	expect(storage.bars.range(0, 0, 10)).toEqual([]);
	expect(storage.segments.list(0)).toEqual([]);
	storage.close();
});

it('lets only one process use a database', () =>
	withFile((path) => {
		const unlock = lockDatabase(path);
		expect(() => lockDatabase(path)).toThrow('already using');
		unlock();
		lockDatabase(path)();
	}));

it('finds series exactly on the edge of a level', () => {
	const storage = openStorage(':memory:');
	const base = { market: 0, side: 1 as const, startTs: 0, priceBefore: 1, usd: 5, trades: 1, effectBps: 0 };
	const unknown = {
		sizeRank: null,
		efficiency: null,
		label: null,
		ret10: null,
		ret60: null,
		ret300: null,
		revertedTs: null,
	};
	const prices = [1.14, 1.15, 1.16]; // 115 * 0.01 is a little more than 1.15
	storage.series.add(prices.map((lastPrice, i) => ({ ...base, ...unknown, knownTs: i, lastPrice })));
	for (const { level } of storage.series.largestByLevel(0, 0, 10, 0.01)) {
		expect(storage.series.largestAt(0, 0, 10, 0.01, level).map((row) => row.lastPrice)).toEqual([level / 100]);
	}
	storage.close();
});

it('reads series known at the same moment in the order in which they are ranked live', () => {
	const { ranks } = openStorage(':memory:');
	const entry = { knownTs: 1, size: 1, effect: 1, sizeClass: null };
	ranks.add(0, [
		{ ...entry, side: 1 },
		{ ...entry, side: -1 },
	]);
	expect(ranks.range(0, 0).map((row) => row.side)).toEqual([1, -1]);
	expect(ranks.next(0, 0, 10).map((row) => row.side)).toEqual([1, -1]);
});

it('compares closes in common seconds', () => {
	const { bars } = openStorage(':memory:');
	const bar = (ts: number, close: number) => ({ ts, open: close, high: close, low: close, close });
	bars.add(0, [bar(0, 100), bar(1000, 101), bar(2000, 102), bar(4000, 104)], []);
	bars.add(1, [bar(0, 103), bar(1000, 101.5), bar(2000, 101), bar(3000, 110), bar(4000, 104.5)], []);
	expect(bars.closeDiffs(0, 1, 0, 5000)).toEqual([
		{ refClose: 100, diff: 3 },
		{ refClose: 101, diff: 0.5 },
		{ refClose: 102, diff: -1 },
		{ refClose: 104, diff: 0.5 },
	]);
	expect(bars.closeDiffs(0, 1, 2000, 4000)).toEqual([{ refClose: 102, diff: -1 }]);
	expect(bars.closeDiffs(1, 0, 2000, 4000)).toEqual([{ refClose: 101, diff: 1 }]);
	// A long period with few common seconds keeps them all
	expect(bars.closeDiffs(0, 1, 0, 200_000_000)).toHaveLength(4);
});

it('keeps the common seconds of a quiet market in a long period', () => {
	const { bars } = openStorage(':memory:');
	const bar = (ts: number, close: number) => ({ ts, open: close, high: close, low: close, close });
	// Only odd seconds are common, which sampling by time with a step of whole even seconds would all miss.
	const times = [1000, 3000, 7000, 99_999_000];
	bars.add(
		0,
		times.map((ts) => bar(ts, 100)),
		[],
	);
	bars.add(
		1,
		times.map((ts) => bar(ts, 101)),
		[],
	);
	expect(bars.closeDiffs(0, 1, 0, 200_000_000)).toHaveLength(4);
});

it('keeps every common second of a quiet market next to a busy reference', () => {
	const { bars } = openStorage(':memory:');
	const bar = (ts: number, close: number) => ({ ts, open: close, high: close, low: close, close });
	bars.add(
		0,
		Array.from({ length: 100_001 }, (_, i) => bar(i * 1000, 100)),
		[],
	);
	bars.add(
		1,
		[1000, 3000, 7000, 99_999_000].map((ts) => bar(ts, 101)),
		[],
	);
	expect(bars.closeDiffs(0, 1, 0, 200_000_000)).toEqual(Array(4).fill({ refClose: 100, diff: 1 }));
	expect(bars.closeDiffs(1, 0, 0, 200_000_000)).toEqual(Array(4).fill({ refClose: 101, diff: -1 }));
});

it('samples at most 50 000 common seconds evenly by count', () => {
	const { bars } = openStorage(':memory:');
	const bar = (ts: number, close: number) => ({ ts, open: close, high: close, low: close, close });
	const count = 100_001; // every third common second is taken: 33 334 of them
	bars.add(
		0,
		Array.from({ length: count }, (_, i) => bar(i * 1000, i)),
		[],
	);
	bars.add(
		1,
		Array.from({ length: count }, (_, i) => bar(i * 1000, i + 1)),
		[],
	);
	const diffs = bars.closeDiffs(0, 1, 0, count * 1000);
	expect(diffs).toHaveLength(33_334);
	expect(diffs.slice(0, 3)).toEqual([
		{ refClose: 0, diff: 1 },
		{ refClose: 3, diff: 1 },
		{ refClose: 6, diff: 1 },
	]);
	expect(diffs.at(-1)!.refClose).toBe(99_999);
});
