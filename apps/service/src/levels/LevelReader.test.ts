import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Market } from '@tapelog/contracts';
import { afterAll, expect, it } from 'vitest';
import { Ingest } from '../feed/Ingest.ts';
import { openStorage } from '../storage/index.ts';
import { market } from '../testing/market.ts';
import { makeTrades } from '../testing/trades.ts';
import { BarCache } from './BarCache.ts';
import { LevelReader } from './LevelReader.ts';
import { levelDetail } from './levelDetail.ts';
import { levelColumn } from './levelsView.ts';

const dir = mkdtempSync(join(tmpdir(), 'tapelog-'));
afterAll(() => rmSync(dir, { recursive: true }));

it('reads the markets of a view in workers as one process would, also when polled', async () => {
	const path = join(dir, 'levels.db');
	const storage = openStorage(path);
	const other: Market = { ...market, id: 1, symbol: 'OTHER' };
	const trades = makeTrades(1);
	for (const [stored, shift] of [[market, 0] as const, [other, 7.3] as const]) {
		const ingest = new Ingest({ storage, market: stored });
		for (const trade of trades) ingest.push({ ...trade, price: trade.price + shift });
		ingest.commit(true);
	}
	const query = { fromTs: 0, toTs: trades.at(-1)!.ts, step: 50, xBps: 20, horizonMs: 3600_000 };
	const cache = new BarCache(storage);
	const columnsFrom = (fromTs: number) =>
		[market, other].map((m, i) => levelColumn(storage, cache, m, i ? market.id : undefined, { ...query, fromTs }));
	const level = columnsFrom(0)[0]!.rows.find((row) => row.visits > 1)!.level;

	const reader = new LevelReader(path);
	try {
		// The second query is answered from the bars the workers keep, the third drops the first second.
		for (const fromTs of [0, 0, 1000]) {
			expect((await reader.view([market, other], { ...query, fromTs })).columns).toEqual(columnsFrom(fromTs));
		}
		expect(await reader.detail(market, query, level)).toEqual(levelDetail(storage, cache, market, level, query));
	} finally {
		await reader.close();
		storage.close();
	}
}, 20_000); // starting the workers takes seconds when all tests run
