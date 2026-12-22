import { DAY, type Trade } from '@tapelog/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settle } from '../fakeTime.ts';
import { openSocket } from '../openSocket.ts';
import type { Hole, TradePoint } from '../types.ts';
import { readFixture } from './fixtures/readFixture.ts';
import { HyperliquidExchange } from './HyperliquidExchange.ts';
import type { RawTrade } from './trades.ts';

vi.mock('../openSocket.ts', () => ({ openSocket: vi.fn(() => () => {}) }));

/** Messages after a subscription: the answer, the last 3 trades of the snapshot, live trades and a pong. */
const stream = readFixture<string[]>('stream-ETH.json');
/** The latest BTC trades, newest first. */
const latest = readFixture<RawTrade[]>('recentTrades-BTC.json');

/** The stream's trades by id, to make messages of. */
const rawTrades = new Map(
	stream.flatMap((text) => {
		const { channel, data } = JSON.parse(text) as { channel: string; data: RawTrade[] };
		return channel === 'trades' ? data.map((trade) => [trade.tid, trade] as const) : [];
	}),
);
/** A trades message with these trades of the stream. */
const message = (...ids: number[]) => JSON.stringify({ channel: 'trades', data: ids.map((id) => rawTrades.get(id)) });

/** The latest BTC trades, oldest first, as stream trades messages of one trade each. */
const btc = latest.toReversed().map((trade) => JSON.stringify({ channel: 'trades', data: [trade] }));
const answer = (coin: string, method = 'subscribe') =>
	JSON.stringify({ channel: 'subscriptionResponse', data: { method, subscription: { type: 'trades', coin } } });
const request = (coin: string, method = 'subscribe') =>
	JSON.stringify({ method, subscription: { type: 'trades', coin } });

/** One exchange, whose streams share the socket: gives the handlers that openSocket received and what was sent. */
function exchange() {
	const instance = new HyperliquidExchange();
	const sent: string[] = [];
	const handlers = () => vi.mocked(openSocket).mock.lastCall![1];
	/** A new connection: the previous one, if any, is reported closed first, as openSocket does. */
	const connect = () => {
		handlers().onState(false);
		handlers().onOpen!((message) => sent.push(message));
	};
	const receive = (messages: string[]) => messages.forEach((text) => handlers().onMessage(text));
	/** Opens the stream of a coin and gives the trades passed on, those reported missed and connection states. */
	const open = (coin: string, after?: TradePoint) => {
		const passed: [Trade, boolean][] = [];
		const missed: [TradePoint, TradePoint][] = [];
		const states: boolean[] = [];
		const onTrade = (trade: Trade, isNext: boolean) => void passed.push([trade, isNext]);
		const onMissed = (before: TradePoint, next: TradePoint) => void missed.push([before, next]);
		const close = instance.openStream(
			{ symbol: coin, contractSize: null },
			{ onTrade, onMissed, onState: (isConnected) => void states.push(isConnected) },
			after,
		);
		return { passed, missed, states, close };
	};
	return { sent, handlers, connect, receive, open };
}

/** Opens the ETH stream of a new exchange. */
function open(after?: TradePoint) {
	const shared = exchange();
	return { ...shared, ...shared.open('ETH', after) };
}

const idsOf = (passed: [Trade, boolean][]) => passed.map(([trade, isNext]) => [trade.id, isNext]);

beforeEach(() => {
	vi.mocked(openSocket).mockClear();
	vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it('subscribes to the trades of the coin on every connection and pings', () => {
	const { handlers, sent, connect, receive } = open();
	expect(vi.mocked(openSocket).mock.lastCall![0]).toBe('wss://api.hyperliquid.xyz/ws');
	expect(handlers().ping).toBe('{"method":"ping"}');
	connect();
	receive([stream[0]!]);
	connect();
	const subscribe = '{"method":"subscribe","subscription":{"type":"trades","coin":"ETH"}}';
	expect(sent).toEqual([subscribe, subscribe]);
});

it('is connected only from the subscription answer, and restarts the socket on an error', () => {
	const { handlers, states, connect, receive } = open();
	// The subscription answer, trades and a pong.
	expect([stream[0]!, stream[1]!, stream[4]!].map(handlers().isSubscribed!)).toEqual([true, false, false]);
	connect();
	receive([stream[4]!]);
	expect(states).toEqual([]);
	receive([stream[0]!]);
	expect(states).toEqual([true]);
	// Checked live on 2026-12-21 with a subscription of an unknown type.
	const error = JSON.stringify({ channel: 'error', data: 'Error parsing JSON into valid websocket request' });
	expect(() => handlers().onMessage(error)).toThrow('Error parsing JSON');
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

it('continues without a mark after a reconnection whose snapshot reaches back past the last trade', () => {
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
		[208478904635303, true],
		[165015552600507, true],
	]);
});

it('marks the first new trade after a reconnection whose snapshot starts after the last trade', () => {
	const { passed, connect, receive } = open();
	connect();
	receive([stream[0]!, message(902363627760252)]);
	connect();
	receive([stream[0]!, message(464768375957067, 704940048623812), message(208478904635303)]);
	expect(idsOf(passed)).toEqual([
		[902363627760252, false],
		[464768375957067, false],
		[704940048623812, true],
		[208478904635303, true],
	]);
});

it('reports trades that the snapshot of a reconnection has and the stream never brought', () => {
	const { passed, missed, connect, receive } = open();
	connect();
	receive([stream[0]!, message(902363627760252, 704940048623812)]);
	connect();
	// The snapshot has trade 464768375957067 between the two passed before.
	receive([stream[0]!, message(902363627760252, 464768375957067, 704940048623812), message(208478904635303)]);
	expect(missed).toEqual([
		[
			{ id: 902363627760252, ts: 1797844559605 },
			{ id: 704940048623812, ts: rawTrades.get(704940048623812)!.time },
		],
	]);
	expect(idsOf(passed).slice(2)).toEqual([[208478904635303, true]]);
});

it('after a restart drops the stored trades of the snapshot and continues from the last one', () => {
	const { passed, connect, receive } = open({ id: 464768375957067, ts: 1797844560479 });
	connect();
	receive(stream);
	expect(idsOf(passed)).toEqual([
		[704940048623812, true],
		[208478904635303, true],
		[165015552600507, true],
	]);
});

describe('one socket for all coins', () => {
	it('subscribes coins one at a time, routes trades by coin and connects each by its own answer', () => {
		const { sent, connect, receive, open } = exchange();
		const eth = open('ETH');
		const btcStream = open('BTC');
		expect(openSocket).toHaveBeenCalledTimes(1);
		connect();
		expect(sent).toEqual([request('ETH')]);
		receive([stream[0]!]);
		expect(sent).toEqual([request('ETH'), request('BTC')]);
		expect([eth.states, btcStream.states]).toEqual([[true], []]);
		receive([answer('BTC'), stream[1]!, btc[0]!, btc[1]!, stream[3]!]);
		expect(btcStream.states).toEqual([true]);
		expect(idsOf(eth.passed).map(([id]) => id)).toEqual([
			902363627760252, 464768375957067, 704940048623812, 208478904635303,
		]);
		expect(idsOf(btcStream.passed)).toEqual([
			[latest.at(-1)!.tid, false],
			[latest.at(-2)!.tid, true],
		]);
	});

	it('disconnects every coin when the socket drops and subscribes them all again with their snapshots', () => {
		const { sent, connect, receive, open } = exchange();
		const eth = open('ETH');
		const btcStream = open('BTC');
		connect();
		receive([stream[0]!, answer('BTC'), stream[1]!, btc[0]!]);
		connect();
		expect([eth.states, btcStream.states]).toEqual([
			[true, false],
			[true, false],
		]);
		expect(sent.slice(2)).toEqual([request('ETH')]);
		// Each snapshot reaches back past the coin's last trade, so nothing is marked.
		receive([
			stream[0]!,
			answer('BTC'),
			stream[2]!,
			JSON.stringify({ channel: 'trades', data: latest.slice(-3).toReversed() }),
		]);
		receive([btc[3]!]);
		expect(sent.slice(2)).toEqual([request('ETH'), request('BTC')]);
		expect(idsOf(eth.passed).slice(3)).toEqual([]);
		expect(idsOf(btcStream.passed)).toEqual(
			latest
				.slice(-4)
				.toReversed()
				.map(({ tid }, i) => [tid, i > 0]),
		);
	});

	it('unsubscribes only the closed coin and closes the socket with the last one', () => {
		const { sent, connect, receive, open } = exchange();
		const closeSocket = vi.fn();
		vi.mocked(openSocket).mockReturnValueOnce(closeSocket);
		const eth = open('ETH');
		const btcStream = open('BTC');
		connect();
		receive([stream[0]!, answer('BTC')]);
		eth.close();
		eth.close();
		expect(sent.at(-1)).toBe(request('ETH', 'unsubscribe'));
		receive([answer('ETH', 'unsubscribe'), stream[1]!, btc[0]!]);
		expect(eth.passed).toEqual([]);
		expect(btcStream.passed).toHaveLength(1);
		expect(closeSocket).not.toHaveBeenCalled();
		btcStream.close();
		expect(closeSocket).toHaveBeenCalledTimes(1);
		expect(sent.filter((text) => text.includes('unsubscribe'))).toHaveLength(1);
		open('SOL');
		expect(openSocket).toHaveBeenCalledTimes(2);
	});

	it('never unsubscribes a coin whose subscription was not sent', () => {
		const { sent, connect, open } = exchange();
		open('ETH');
		const btcStream = open('BTC');
		connect();
		btcStream.close();
		expect(sent).toEqual([request('ETH')]);
	});

	it('stops subscribing a coin that the socket closes on three times in a row, and goes on with the others', () => {
		// An unknown coin closes the socket at once (checked live on 2026-12-22).
		const { sent, connect, receive, open } = exchange();
		const unknown = open('NOPE');
		const eth = open('ETH');
		connect();
		connect();
		connect();
		expect(sent).toEqual([request('NOPE'), request('NOPE'), request('NOPE')]);
		connect();
		expect(sent.at(-1)).toBe(request('ETH'));
		receive([stream[0]!, stream[1]!]);
		expect(eth.passed).toHaveLength(3);
		expect(unknown.states).toEqual([]);
		expect(console.error).toHaveBeenCalledWith(
			'Hyperliquid NOPE: the socket closed before every answer: not subscribed again',
		);
	});

	it('takes the first live trades as the snapshot when the snapshot is empty', () => {
		const { passed, connect, receive } = open();
		connect();
		receive([stream[0]!, JSON.stringify({ channel: 'trades', data: [] }), stream[3]!, stream[5]!]);
		expect(idsOf(passed)).toEqual([
			[208478904635303, false],
			[165015552600507, true],
		]);
	});
});

describe('loadHole', () => {
	beforeEach(() => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => Response.json(latest)),
		);
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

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

	it('tries a failed request again, and passes on the error of the last attempt', async () => {
		vi.useFakeTimers();
		vi.mocked(fetch).mockResolvedValueOnce(new Response('', { status: 503 }));
		expect(await settle(load(between(2, 1)))).toEqual([]);
		expect(fetch).toHaveBeenCalledTimes(2);
		vi.mocked(fetch).mockResolvedValue(new Response('', { status: 429 }));
		await expect(settle(load(between(8, 1)))).rejects.toThrow('Hyperliquid REST 429');
		expect(fetch).toHaveBeenCalledTimes(7);
	});
});
