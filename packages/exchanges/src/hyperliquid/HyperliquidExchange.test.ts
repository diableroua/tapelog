import { DAY, type Trade } from '@tapelog/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openSocket } from '../openSocket.ts';
import type { Hole } from '../types.ts';
import { readFixture } from './fixtures/readFixture.ts';
import { HyperliquidExchange } from './HyperliquidExchange.ts';
import type { RawTrade } from './trades.ts';

vi.mock('../openSocket.ts', () => ({ openSocket: vi.fn(() => () => {}) }));

const ETH = { symbol: 'ETH', contractSize: null };
/** Messages after a subscription: the answer, the last 3 trades of the snapshot, live trades and a pong. */
const stream = readFixture<string[]>('stream-ETH.json');
/** The latest BTC trades, newest first. */
const latest = readFixture<RawTrade[]>('recentTrades-BTC.json');

/** Opens a stream and gives the handlers that openSocket received, and the trades passed on. */
function open() {
	const passed: [Trade, boolean][] = [];
	const exchange = new HyperliquidExchange();
	exchange.openStream(ETH, { onTrade: (trade, isNext) => passed.push([trade, isNext]), onState: () => {} });
	const [url, handlers] = vi.mocked(openSocket).mock.lastCall!;
	const sent: string[] = [];
	const connect = () => handlers.onOpen!((message) => sent.push(message));
	const receive = (messages: string[]) => messages.forEach(handlers.onMessage);
	return { url, handlers, sent, passed, connect, receive };
}

const idsOf = (passed: [Trade, boolean][]) => passed.map(([trade, isNext]) => [trade.id, isNext]);

it('subscribes to the trades of the coin on every connection and pings', () => {
	const { url, handlers, sent, connect } = open();
	expect(url).toBe('wss://api.hyperliquid.xyz/ws');
	expect(handlers.ping).toBe('{"method":"ping"}');
	connect();
	connect();
	const subscribe = '{"method":"subscribe","subscription":{"type":"trades","coin":"ETH"}}';
	expect(sent).toEqual([subscribe, subscribe]);
});

it('reads trades with the aggressor side and passes the snapshot trade sent again once', () => {
	const { passed, connect, receive } = open();
	connect();
	receive(stream);
	expect(passed[0]).toEqual([
		{ id: 902363627760252, ts: 1797844559605, price: 1497.2, qty: 0.0617, side: -1 },
		false,
	]);
	expect(passed[1]).toEqual([{ id: 464768375957067, ts: 1797844560479, price: 1497.3, qty: 0.008, side: 1 }, true]);
	// The last trade of the snapshot comes again in the first live message.
	expect(idsOf(passed)).toEqual([
		[902363627760252, false],
		[464768375957067, true],
		[704940048623812, true],
		[208478904635303, true],
		[165015552600507, true],
	]);
});

it('drops the snapshot of a new connection and marks the first new trade', () => {
	const { passed, connect, receive } = open();
	connect();
	receive(stream.slice(0, 3));
	connect();
	// The snapshot repeats trades already passed, then the stream goes on.
	receive(stream);
	expect(idsOf(passed)).toEqual([
		[902363627760252, false],
		[464768375957067, true],
		[704940048623812, true],
		[208478904635303, false],
		[165015552600507, true],
	]);
});

describe('loadHole', () => {
	beforeEach(() => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => Response.json(latest)),
		);
	});
	afterEach(() => vi.unstubAllGlobals());

	/** A hole between two of the latest trades, by their index from the newest. */
	const between = (after: number, before: number): Hole => {
		const point = (i: number) => ({ id: latest[i]!.tid, ts: latest[i]!.time });
		return { after: point(after), fromTs: 0, before: point(before) };
	};
	const load = async (hole: Hole) => {
		const trades: Trade['id'][] = [];
		for await (const batch of new HyperliquidExchange().loadHole({ symbol: 'BTC', contractSize: null }, hole)) {
			trades.push(...batch.map((trade) => trade.id));
		}
		return trades;
	};

	it('fills a hole that the latest trades reach back to', async () => {
		// Both ends share their millisecond with other trades, so they are found by id.
		expect(await load(between(8, 1))).toEqual(
			latest
				.slice(2, 8)
				.reverse()
				.map((trade) => trade.tid),
		);
		const [url, init] = vi.mocked(fetch).mock.lastCall!;
		expect(url).toBe('https://api.hyperliquid.xyz/info');
		expect(init?.body).toBe('{"type":"recentTrades","coin":"BTC"}');
	});

	it('says that there is no history when the latest trades do not reach the hole', async () => {
		const older = { id: 1, ts: latest.at(-1)!.time - 1000 };
		await expect(load({ ...between(0, 0), after: older })).rejects.toThrow(/^Hyperliquid keeps no trade history$/);
	});

	it('says the same for the history before the first trade of a new ticker', async () => {
		const first = between(0, 0).before;
		const hole = { after: undefined, fromTs: first.ts - 8 * DAY, before: first };
		await expect(load(hole)).rejects.toThrow(/^Hyperliquid keeps no trade history$/);
	});

	it('passes on a failed request as it is', async () => {
		vi.mocked(fetch).mockResolvedValue(new Response('', { status: 429 }));
		await expect(load(between(8, 1))).rejects.toThrow('Hyperliquid REST 429');
	});
});
