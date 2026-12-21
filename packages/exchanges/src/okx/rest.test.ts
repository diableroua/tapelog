import { afterEach, expect, it, vi } from 'vitest';
import { OkxRest } from './rest.ts';

afterEach(() => vi.unstubAllGlobals());

/**
 * Plays history-trades as checked live on 2026-12-21, for trades 1 to newest, trade i at i s.
 * Both kinds of `after` return the trades below it, newest first: type=1 below an id, type=2 before a time.
 */
function serve(newest: number) {
	const fetch = vi.fn(async (url: string) => {
		const params = new URL(url).searchParams;
		const after = Number(params.get('after'));
		const below = params.get('type') === '1' ? after : Math.ceil(after / 1000);
		const top = Math.min(below - 1, newest);
		const ids = Array.from({ length: Number(params.get('limit')) }, (_, i) => top - i).filter((id) => id >= 1);
		const data = ids.map((id) => ({ tradeId: String(id), px: '10', sz: '3', side: 'buy', ts: String(id * 1000) }));
		return Response.json({ code: '0', msg: '', data });
	});
	vi.stubGlobal('fetch', fetch);
	return fetch;
}
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const ids = (trades: { id: number }[]) => trades.map((trade) => trade.id);

it('gives 800 trades from an id on, oldest first, in coins', async () => {
	const fetch = serve(5000);
	const trades = await new OkxRest().tradesFrom('BTC-USDT-SWAP', 0.01, 1001);
	expect(ids(trades)).toEqual(range(1001, 1800));
	expect(trades[0]).toEqual({ id: 1001, ts: 1_001_000, price: 10, qty: 0.03, side: 1 });
	expect(fetch).toHaveBeenCalledTimes(8);
});

it('stops at the newest trade without repeating it', async () => {
	serve(1250);
	expect(ids(await new OkxRest().tradesFrom('BTC-USDT-SWAP', 0.01, 1001))).toEqual(range(1001, 1250));
	// Past the newest trade the newest ones come back, all below the id asked for.
	serve(1250);
	expect(await new OkxRest().tradesFrom('BTC-USDT-SWAP', 0.01, 1251)).toEqual([]);
});

it('starts at a time with the trade that follows the last one before it', async () => {
	serve(5000);
	const trades = await new OkxRest().tradesSince('BTC-USDT-SWAP', 0.01, 2_000_000);
	expect(ids(trades)).toEqual(range(2000, 2799));
	expect(ids(await new OkxRest().tradesSince('BTC-USDT-SWAP', 0.01, 2_000_001))).toEqual(range(2001, 2800));
});

it('starts from the first trade when nothing was traded before the time', async () => {
	serve(5000);
	expect(ids(await new OkxRest().tradesSince('BTC-USDT-SWAP', 0.01, 500))).toEqual(range(1, 800));
});
