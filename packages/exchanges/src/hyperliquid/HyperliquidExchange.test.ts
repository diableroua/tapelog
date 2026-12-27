import { DAY, type Trade } from '@tapelog/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settle } from '../testing/fakeTime.ts';
import { openSocket } from '../openSocket.ts';
import { HistoryLimit } from '../HistoryLimit.ts';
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
const message = (...ids: number[]) =>
  JSON.stringify({ channel: 'trades', data: ids.map((id) => rawTrades.get(id)) });

/** The latest BTC trades, oldest first, as stream trades messages of one trade each. */
const btc = latest
  .toReversed()
  .map((trade) => JSON.stringify({ channel: 'trades', data: [trade] }));
const answer = (coin: string, method = 'subscribe') =>
  JSON.stringify({
    channel: 'subscriptionResponse',
    data: { method, subscription: { type: 'trades', coin } },
  });
const request = (coin: string, method = 'subscribe') =>
  JSON.stringify({ method, subscription: { type: 'trades', coin } });

/** The coins that metaAndAssetCtxs lists. */
let listed: string[];
/** Lets timers and requests run without reaching the 10 s that a subscription waits for its answer. */
const flush = async () => {
  for (let i = 0; i < 5; i++) await vi.advanceTimersByTimeAsync(1);
};

/** One exchange, whose streams share the socket: gives the handlers that openSocket received and what was sent. */
function exchange() {
  const instance = new HyperliquidExchange();
  const sent: string[] = [];
  const restart = vi.fn();
  const handlers = () => vi.mocked(openSocket).mock.lastCall![1];
  /** A new connection: the previous one, if any, is reported closed first, as openSocket does. */
  const connect = async () => {
    handlers().onState(false);
    handlers().onOpen!((text) => sent.push(text), restart);
    await flush();
  };
  const receive = (messages: string[]) => messages.forEach((text) => handlers().onMessage(text));
  /** Opens the stream of a coin and gives the trades passed on, those reported missed and connection states. */
  const open = (coin: string, after?: TradePoint) => {
    const passed: [Trade, boolean][] = [];
    const missed: [TradePoint, TradePoint][] = [];
    const states: boolean[] = [];
    const onTrade = (trade: Trade, isNext: boolean) => {
      passed.push([trade, isNext]);
    };
    const onMissed = (before: TradePoint, next: TradePoint) => {
      missed.push([before, next]);
    };
    const close = instance.openStream(
      { symbol: coin, contractSize: null },
      {
        onTrade,
        onMissed,
        onState: (isConnected) => {
          states.push(isConnected);
        },
      },
      after,
    );
    return { passed, missed, states, close };
  };
  return { sent, restart, handlers, connect, receive, open };
}

/** Opens the ETH stream of a new exchange. */
function openEth(after?: TradePoint) {
  const shared = exchange();
  return { ...shared, ...shared.open('ETH', after) };
}

const idsOf = (passed: [Trade, boolean][]) => passed.map(([trade, isNext]) => [trade.id, isNext]);

describe('openStream', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(openSocket).mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    listed = ['BTC', 'ETH', 'MATIC'];
    const universe = () => [{ universe: listed.map((name) => ({ name, szDecimals: 0 })) }, []];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(universe())),
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('subscribes to the trades of the coin on every connection and pings', async () => {
    const { handlers, sent, connect, receive } = openEth();
    expect(vi.mocked(openSocket).mock.lastCall![0]).toBe('wss://api.hyperliquid.xyz/ws');
    expect(handlers().ping).toBe('{"method":"ping"}');
    await connect();
    receive([stream[0]!]);
    await connect();
    const subscribe = '{"method":"subscribe","subscription":{"type":"trades","coin":"ETH"}}';
    expect(sent).toEqual([subscribe, subscribe]);
    expect(vi.mocked(fetch).mock.lastCall![1]?.body).toBe('{"type":"metaAndAssetCtxs"}');
  });

  it('is connected only from the subscription answer, and restarts the socket on an error', async () => {
    const { handlers, states, connect, receive } = openEth();
    // The subscription answer, trades and a pong.
    expect([stream[0]!, stream[1]!, stream[4]!].map(handlers().isSubscribed!)).toEqual([
      true,
      false,
      false,
    ]);
    await connect();
    receive([stream[4]!]);
    expect(states).toEqual([]);
    receive([stream[0]!]);
    expect(states).toEqual([true]);
    // Checked live on 2026-12-21 with a subscription of an unknown type.
    const error = JSON.stringify({
      channel: 'error',
      data: 'Error parsing JSON into valid websocket request',
    });
    expect(() => handlers().onMessage(error)).toThrow('Error parsing JSON');
  });

  it('reads trades with the aggressor side and passes the snapshot trade sent again once', async () => {
    const { passed, connect, receive } = openEth();
    await connect();
    receive(stream);
    expect(passed[0]).toEqual([
      { id: 902363627760252, ts: 1797844559605, price: 1497.2, qty: 0.0617, side: -1 },
      false,
    ]);
    expect(passed[1]).toEqual([
      { id: 464768375957067, ts: 1797844560479, price: 1497.3, qty: 0.008, side: 1 },
      true,
    ]);
    // The last trade of the snapshot comes again in the first live message.
    expect(idsOf(passed)).toEqual([
      [902363627760252, false],
      [464768375957067, true],
      [704940048623812, true],
      [208478904635303, true],
      [165015552600507, true],
    ]);
  });

  it('continues without a mark after a reconnection whose snapshot reaches back past the last trade', async () => {
    const { passed, connect, receive } = openEth();
    await connect();
    receive(stream.slice(0, 3));
    await connect();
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

  it('marks the first new trade after a reconnection whose snapshot starts after the last trade', async () => {
    const { passed, connect, receive } = openEth();
    await connect();
    receive([stream[0]!, message(902363627760252)]);
    await connect();
    receive([stream[0]!, message(464768375957067, 704940048623812), message(208478904635303)]);
    expect(idsOf(passed)).toEqual([
      [902363627760252, false],
      [464768375957067, false],
      [704940048623812, true],
      [208478904635303, true],
    ]);
  });

  it('reports trades that the snapshot of a reconnection has and the stream never brought', async () => {
    const { passed, missed, connect, receive } = openEth();
    await connect();
    receive([stream[0]!, message(902363627760252, 704940048623812)]);
    await connect();
    // The snapshot has trade 464768375957067 between the two passed before.
    receive([
      stream[0]!,
      message(902363627760252, 464768375957067, 704940048623812),
      message(208478904635303),
    ]);
    expect(missed).toEqual([
      [
        { id: 902363627760252, ts: 1797844559605 },
        { id: 704940048623812, ts: rawTrades.get(704940048623812)!.time },
      ],
    ]);
    expect(idsOf(passed).slice(2)).toEqual([[208478904635303, true]]);
  });

  it('after a restart drops the stored trades of the snapshot and continues from the last one', async () => {
    const { passed, connect, receive } = openEth({ id: 464768375957067, ts: 1797844560479 });
    await connect();
    receive(stream);
    expect(idsOf(passed)).toEqual([
      [704940048623812, true],
      [208478904635303, true],
      [165015552600507, true],
    ]);
  });

  it('takes the first live trades as the snapshot when the snapshot is empty', async () => {
    const { passed, connect, receive } = openEth();
    await connect();
    receive([stream[0]!, JSON.stringify({ channel: 'trades', data: [] }), stream[3]!, stream[5]!]);
    expect(idsOf(passed)).toEqual([
      [208478904635303, false],
      [165015552600507, true],
    ]);
  });

  it('does not take live trades for a snapshot when the subscription is answered twice', async () => {
    const { passed, connect, receive } = openEth();
    await connect();
    receive([stream[0]!, stream[1]!, stream[0]!, message(208478904635303)]);
    expect(idsOf(passed).at(-1)).toEqual([208478904635303, true]);
  });

  it('shares one socket, routes trades by coin and connects each coin by its own answer', async () => {
    const { sent, connect, receive, open } = exchange();
    const eth = open('ETH');
    const btcStream = open('BTC');
    expect(openSocket).toHaveBeenCalledTimes(1);
    await connect();
    expect(sent).toEqual([request('ETH'), request('BTC')]);
    receive([stream[0]!]);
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
    // One list of coins serves both.
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('disconnects every coin when the socket drops and subscribes them all again at once', async () => {
    const { sent, connect, receive, open } = exchange();
    const eth = open('ETH');
    const btcStream = open('BTC');
    await connect();
    receive([stream[0]!, answer('BTC'), stream[1]!, btc[0]!]);
    await connect();
    expect([eth.states, btcStream.states]).toEqual([
      [true, false],
      [true, false],
    ]);
    expect(sent.slice(2)).toEqual([request('ETH'), request('BTC')]);
    // Each snapshot reaches back past the coin's last trade, so nothing is marked.
    const snapshot = JSON.stringify({ channel: 'trades', data: latest.slice(-3).toReversed() });
    receive([stream[0]!, answer('BTC'), stream[2]!, snapshot, btc[3]!]);
    expect(idsOf(eth.passed)).toHaveLength(3);
    expect(idsOf(btcStream.passed)).toEqual(
      latest
        .slice(-4)
        .toReversed()
        .map(({ tid }, i) => [tid, i > 0]),
    );
  });

  it('unsubscribes only the closed coin and closes the socket with the last one', async () => {
    const { sent, connect, receive, open } = exchange();
    const closeSocket = vi.fn();
    vi.mocked(openSocket).mockReturnValueOnce(closeSocket);
    const eth = open('ETH');
    const btcStream = open('BTC');
    await connect();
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
    open('MATIC');
    expect(openSocket).toHaveBeenCalledTimes(2);
  });

  it('unsubscribes a closed coin whose answer comes only after it was closed', async () => {
    const { sent, connect, receive, open } = exchange();
    open('ETH');
    const btcStream = open('BTC');
    await connect();
    btcStream.close();
    expect(sent).toEqual([request('ETH'), request('BTC')]);
    receive([answer('BTC')]);
    expect(sent.at(-1)).toBe(request('BTC', 'unsubscribe'));
  });

  it('never subscribes a coin that Hyperliquid does not list, and starts it once it does', async () => {
    // An unknown coin closes the socket at once (checked live on 2026-12-22).
    const { sent, connect, receive, open } = exchange();
    const eth = open('ETH');
    const unknown = open('NEW');
    await connect();
    expect(sent).toEqual([request('ETH')]);
    expect(console.error).toHaveBeenCalledWith(
      'Hyperliquid does not list NEW: not subscribed, checked again every minute',
    );
    receive([stream[0]!]);
    expect([eth.states, unknown.states]).toEqual([[true], []]);
    // It is checked every minute, and the list is asked for at most once a minute.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sent).toEqual([request('ETH')]);
    listed.push('NEW');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toEqual([request('ETH'), request('NEW')]);
    receive([answer('NEW')]);
    expect(unknown.states).toEqual([true]);
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  it('restarts the socket when an answer does not come, then waits longer each time for that coin', async () => {
    const { sent, restart, connect, receive, open } = exchange();
    open('ETH');
    const btcStream = open('BTC');
    await connect();
    receive([stream[0]!]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(restart).toHaveBeenCalledTimes(1);
    await connect();
    expect(sent.slice(2)).toEqual([request('ETH'), request('BTC')]);
    receive([stream[0]!]);
    // Missing again: no restart, BTC is checked against the list and subscribed again 20 s later. The list is
    // younger than a minute, so it is not asked for again.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(restart).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(19_000);
    expect(sent).toHaveLength(4);
    await vi.advanceTimersByTimeAsync(1000);
    await flush();
    expect(sent.at(-1)).toBe(request('BTC'));
    expect(fetch).toHaveBeenCalledTimes(1);
    receive([answer('BTC')]);
    expect(btcStream.states).toEqual([true]);
    // Answered, the next missing answer restarts the socket again.
    await connect();
    receive([stream[0]!]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(restart).toHaveBeenCalledTimes(2);
  });

  /** Times out ETH twice, so that a minute after the first list it is checked against a list that waits for `list`. */
  async function retryWithSlowList() {
    const shared = exchange();
    shared.open('ETH');
    await flush();
    await vi.advanceTimersByTimeAsync(60_000);
    await shared.connect();
    await vi.advanceTimersByTimeAsync(10_000);
    await shared.connect();
    let list = (_: Response) => {};
    vi.mocked(fetch).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          list = resolve;
        }),
    );
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(shared.sent).toEqual([request('ETH'), request('ETH')]);
    return {
      ...shared,
      list: () => list(Response.json([{ universe: [{ name: 'ETH', szDecimals: 0 }] }, []])),
    };
  }

  it('does not subscribe again when the answer comes while the list is fetched', async () => {
    const { sent, receive, list } = await retryWithSlowList();
    receive([stream[0]!]);
    list();
    await flush();
    expect(sent).toHaveLength(2);
  });

  it('subscribes once when the socket reconnects while the list is fetched', async () => {
    const { sent, connect, list } = await retryWithSlowList();
    await connect();
    list();
    await flush();
    expect(sent).toEqual([request('ETH'), request('ETH'), request('ETH')]);
  });

  it('answers from the last list when fetching a new one fails, without waiting for it', async () => {
    const { sent, connect, open } = exchange();
    open('ETH');
    await connect();
    await vi.advanceTimersByTimeAsync(60_000);
    vi.mocked(fetch).mockRejectedValue(new TypeError('fetch failed'));
    open('NEW');
    open('BTC');
    await flush();
    expect(sent).toEqual([request('ETH'), request('BTC')]);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(console.error).toHaveBeenCalledWith(
      'Hyperliquid: no new list of coins, the last one is used',
      expect.any(TypeError),
    );
    expect(console.error).toHaveBeenCalledWith(
      'Hyperliquid does not list NEW: not subscribed, checked again every minute',
    );
  });

  it('checks the coins sent when connections keep closing before any answer', async () => {
    const { sent, connect, open } = exchange();
    open('ETH');
    open('BTC');
    await flush();
    await vi.advanceTimersByTimeAsync(60_000);
    listed = ['ETH'];
    await connect();
    await connect();
    await connect();
    expect(console.error).not.toHaveBeenCalled();
    await connect();
    expect(console.error).toHaveBeenCalledWith(
      'Hyperliquid: 3 connections closed before answering ETH, BTC',
    );
    expect(console.error).toHaveBeenCalledWith(
      'Hyperliquid does not list BTC: not subscribed, checked again every minute',
    );
    sent.length = 0;
    await connect();
    expect(sent).toEqual([request('ETH')]);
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
    return { after: point(after), before: point(before) };
  };
  const load = async (hole: Hole) => {
    const trades: Trade['id'][] = [];
    for await (const batch of new HyperliquidExchange().loadHole(
      { symbol: 'BTC', contractSize: null },
      hole,
    )) {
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
    // No batch at all when nothing was traded between the ends.
    const instrument = { symbol: 'BTC', contractSize: null };
    const empty = new HyperliquidExchange().loadHole(instrument, between(2, 1));
    expect(await Array.fromAsync(empty)).toEqual([]);
  });

  it('says that there is no history when the latest trades do not reach the hole', async () => {
    const older = { id: 1, ts: latest.at(-1)!.time - 1000 };
    const batches = new HyperliquidExchange().loadHole(
      { symbol: 'BTC', contractSize: null },
      { ...between(0, 0), after: older },
    );
    // The first step fails already, so nothing was given before the limit.
    await expect(batches.next()).rejects.toThrow(/^Hyperliquid keeps no trade history$/);
  });

  it('gives a limit only for trades it no longer has, and a plain error for a wrong answer', async () => {
    const failure = (hole: Hole) => load(hole).catch((error: unknown) => error);
    const old = { ...between(0, 0), after: { id: 1, ts: 0 } };
    const limit = await failure(old);
    expect(limit).toBeInstanceOf(HistoryLimit);
    expect(limit).toMatchObject({ limit: 'no trade history beyond the last 10 trades' });
    // The list has the trade before the hole, but not the one after it.
    const lagging = await failure({ ...between(8, 1), before: { id: 2, ts: latest[0]!.time } });
    expect(lagging).toMatchObject({ message: 'Hyperliquid has no trade 2 after the hole' });
    expect(lagging).not.toBeInstanceOf(HistoryLimit);
    vi.mocked(fetch).mockResolvedValueOnce(Response.json([null]));
    const broken = await failure(old);
    expect(broken).toBeInstanceOf(TypeError);
  });

  it('takes an empty list, or one that ends before the hole does, for a wrong answer', async () => {
    const before = { id: 2, ts: latest[0]!.time };
    const wrong =
      /^Hyperliquid gave a list of the latest trades that ends before the end of the hole$/;
    const old = { after: { id: 1, ts: 0 }, before };
    vi.mocked(fetch).mockResolvedValueOnce(Response.json([]));
    await expect(load(old)).rejects.toThrow(wrong);
    const error = await load({ ...old, before: { ...before, ts: before.ts + 1 } }).catch(
      (reason: unknown) => reason,
    );
    expect(error).toMatchObject({ message: expect.stringMatching(wrong) });
    expect(error).not.toBeInstanceOf(HistoryLimit);
  });

  it('takes a list that reaches back past the start of the hole without its trade for a wrong answer', async () => {
    const after = { id: 1, ts: latest.at(-1)!.time + 1 };
    const error = await load({ ...between(0, 0), after }).catch((reason: unknown) => reason);
    expect(error).toMatchObject({ message: 'Hyperliquid has no trade 1 before the hole' });
    expect(error).not.toBeInstanceOf(HistoryLimit);
  });

  it('gives the limit for a quiet coin whose only trade is the one after the hole', async () => {
    const only = latest[0]!;
    const before = { id: only.tid, ts: only.time };
    // Received hours ago, and nothing has traded since: the list is short and old, but right.
    vi.mocked(fetch).mockResolvedValueOnce(Response.json([only]));
    const hole = { after: { id: 1, ts: only.time - DAY }, before };
    const error = await load(hole).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(HistoryLimit);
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
