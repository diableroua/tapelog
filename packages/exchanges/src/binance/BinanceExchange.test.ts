import { DAY } from '@tapelog/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BinanceExchange } from './BinanceExchange.ts';

const BTC = { symbol: 'BTCUSDT', contractSize: null };

/** Lets the test play the server. */
class FakeSocket {
	static all: FakeSocket[] = [];
	onmessage: ((event: { data: string }) => void) | undefined;
	url: string;

	constructor(url: string) {
		this.url = url;
		FakeSocket.all.push(this);
	}
	close() {}
}

beforeEach(() => {
	FakeSocket.all = [];
	vi.stubGlobal('WebSocket', FakeSocket);
});
afterEach(() => vi.unstubAllGlobals());

/** An aggTrade message of the combined stream, in the shape checked live on 2026-12-20. */
const aggTrade = (id: number) =>
	JSON.stringify({
		stream: 'btcusdt@aggTrade',
		data: { e: 'aggTrade', E: 1, s: 'BTCUSDT', a: id, p: '45000.1', q: '0.002', T: id, m: false },
	});

function openStream(after?: { id: number; ts: number }) {
	const got: [number | string, boolean][] = [];
	const close = new BinanceExchange('usdm', 'unused').openStream(
		BTC,
		{ onTrade: (trade, isNext) => got.push([trade.id, isNext]), onMissed: () => {}, onState: () => {} },
		after,
	);
	const receive = (...ids: number[]) => ids.forEach((id) => FakeSocket.all[0]!.onmessage!({ data: aggTrade(id) }));
	return { got, close, receive };
}

it('reads trades of the ticker, marks a jump in ids and drops repeated ones', () => {
	const { got, close, receive } = openStream();
	expect(FakeSocket.all[0]!.url).toBe(
		'wss://fstream.binance.com/market/stream?streams=btcusdt%40aggTrade/btcusdt@markPrice@1s',
	);
	receive(10, 11, 11, 9, 15);
	expect(got).toEqual([
		[10, false],
		[11, true],
		[15, false],
	]);
	close();
});

it('after a restart drops the stored trades and continues the last one', () => {
	const { got, close, receive } = openStream({ id: 10, ts: 10 });
	receive(9, 10, 11, 12);
	expect(got).toEqual([
		[11, true],
		[12, true],
	]);
	close();
});

it('after a restart marks the first trade when trades were missed since the last stored one', () => {
	const { got, close, receive } = openStream({ id: 10, ts: 10 });
	receive(13, 14);
	expect(got).toEqual([
		[13, false],
		[14, true],
	]);
	close();
});

it('takes the history of a spot ticker from its first trade, numbered from 0, when days before have no archive', async () => {
	const now = Date.now();
	const fromTs = now - 703 * DAY;
	const firstTs = now - 695 * DAY;
	// Checked live on 2026-12-22: the first aggregate trade of a new spot ticker has id 0, of futures 1.
	const rows = [0, 1, 2].map((a) => ({ a, p: '7.56', q: '1', T: firstTs + a, m: false }));
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string) =>
			url.includes('/aggTrades?') ? Response.json(rows) : new Response(null, { status: 404 }),
		),
	);
	const hole = { after: undefined, fromTs, before: { id: 3, ts: firstTs + 3 } };
	const trades = (await Array.fromAsync(new BinanceExchange('spot', 'unused').loadHole(BTC, hole))).flat();
	expect(trades.map((trade) => trade.id)).toEqual([0, 1, 2]);
	// Days older than about 2 years are not asked of REST.
	const startTime = new URL(
		vi.mocked(fetch).mock.calls.find(([url]) => String(url).includes('/aggTrades?'))![0] as string,
	).searchParams.get('startTime');
	expect(Number(startTime)).toBeGreaterThanOrEqual(now - 700 * DAY);
});
