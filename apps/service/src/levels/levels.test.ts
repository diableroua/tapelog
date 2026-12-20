import { MARKETS } from '@tapelog/contracts';
import { expect, it } from 'vitest';
import { storeAll } from '../testing/storeAll.ts';
import { makeTrades } from '../testing/trades.ts';
import { levelDetail } from './levelDetail.ts';
import { levelRows } from './levelRows.ts';

const market = MARKETS[0]!;

it('levels keep all volume and count visits', () => {
	const trades = makeTrades(3);
	const storage = storeAll(trades);
	const query = { fromTs: 0, toTs: trades.at(-1)!.ts + 60_000, step: 50, xBps: 20, horizonMs: 3600_000 };
	const rows = levelRows(storage, market, query);
	const usd = trades.reduce((sum, t) => sum + t.price * t.qty, 0);
	expect(rows.reduce((sum, r) => sum + r.buyUsd + r.sellUsd, 0)).toBeCloseTo(usd, 0);
	expect(rows.reduce((sum, r) => sum + r.trades, 0)).toBe(trades.length);
	expect(rows.some((r) => r.held > 0 && r.broken > 0 && r.largest)).toBe(true);
	expect(rows.every((r) => Number.isInteger(r.level) && r.price === r.level * 50)).toBe(true);
	const level = rows.find((r) => r.visits > 2 && r.largest)!;
	const detail = levelDetail(storage, market, level.level, query);
	expect(detail.visits).toHaveLength(level.visits);
	expect(detail.series[0]!.usd).toBe(level.largest!.usd);
});
