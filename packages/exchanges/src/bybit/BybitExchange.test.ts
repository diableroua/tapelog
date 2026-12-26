import type { Trade } from '@tapelog/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openSocket } from '../openSocket.ts';
import type { TradePoint } from '../types.ts';
import { noArchives } from '../testing/noArchives.ts';
import { BybitExchange } from './BybitExchange.ts';
import { readFixture } from './fixtures/readFixture.ts';
import type { RawRestTrade } from './trades.ts';

vi.mock('../openSocket.ts', () => ({ openSocket: vi.fn(() => () => {}) }));

const BTC = { symbol: 'BTCUSDT', contractSize: null };
/** Raw stream messages: the subscribe answer, a pong and trades, two of them in one message. */
const raw = readFixture<object[]>('ws-messages.json').map((message) => JSON.stringify(message));
const ACK = raw[0]!;
/** Trade messages of the minutes of the REST answer, which has one more trade at the end. */
const stream = readFixture<string[]>('stream-BTCUSDT.json');
/** The latest trades, newest first. */
const latest = readFixture<{ result: { list: RawRestTrade[] } }>('recent-trade-BTCUSDT.json').result
  .list;
const idsOf = (list: RawRestTrade[]) => list.map((trade) => trade.execId).reverse();

/** Requests wait until the test answers them, in order. */
let answers: ((list: RawRestTrade[] | Error | Response) => void)[];
beforeEach(() => {
  answers = [];
  const answer = (list: RawRestTrade[] | Error | Response) => {
    if (list instanceof Error) return Promise.reject(list);
    if (list instanceof Response) return list;
    return Response.json({ retCode: 0, retMsg: 'OK', result: { list } });
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(
      () =>
        new Promise((resolve) => {
          answers.push((list) => resolve(answer(list)));
        }),
    ),
  );
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/**
 * Opens a stream and gives the handlers that openSocket received, and the trades passed on. onTrade throws for
 * the trade with the id `failOn`, after recording it.
 */
function open(after?: TradePoint, failOn?: Trade['id']) {
  const passed: [Trade['id'], boolean][] = [];
  const missed: [Trade['id'], Trade['id']][] = [];
  const close = new BybitExchange(noArchives).openStream(
    BTC,
    {
      onTrade: (trade, isNext) => {
        passed.push([trade.id, isNext]);
        if (trade.id === failOn) throw new Error('storage failed');
      },
      onMissed: (before, next) => {
        missed.push([before.id, next.id]);
      },
      onState: () => {},
    },
    after,
  );
  const [url, handlers] = vi.mocked(openSocket).mock.lastCall!;
  const sent: string[] = [];
  const connect = () =>
    handlers.onOpen!(
      (message) => sent.push(message),
      () => {},
    );
  const receive = (...messages: string[]) => messages.forEach(handlers.onMessage);
  /** Answers the request for the latest trades of the connection, then waits until they are passed on. */
  const answer = async (list: RawRestTrade[] | Error) => {
    await vi.waitFor(() => expect(answers.length).toBeGreaterThan(0));
    const count = passed.length;
    answers.shift()!(list);
    await vi.waitFor(() => expect(passed.length).toBeGreaterThan(count));
  };
  return { url, handlers, sent, passed, missed, connect, receive, answer, close };
}

/**
 * Answers the oldest request for the latest trades and resolves once the connection that asked has done all it will
 * with them. After the body is parsed only promise reactions are left, and Node runs all of them before an
 * immediate, so nothing can be passed on later.
 */
async function answerToTheEnd(list: RawRestTrade[]) {
  const response = Response.json({ retCode: 0, retMsg: 'OK', result: { list } });
  const json = response.json.bind(response);
  let parsed: Promise<unknown> | undefined;
  vi.spyOn(response, 'json').mockImplementation(() => {
    parsed = json();
    return parsed;
  });
  answers.shift()!(response);
  const drain = () =>
    new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  await drain();
  expect(parsed, 'the answer was read').toBeDefined();
  await parsed;
  await drain();
}

/** A live trade after all trades of the fixtures. */
const later = JSON.stringify({
  topic: 'publicTrade.BTCUSDT',
  data: [{ T: 1797843447600, S: 'Sell', v: '0.5', p: '45429', i: 'later', BT: false }],
});

it('subscribes to the trades of the ticker on every connection and pings', () => {
  const { url, handlers, sent, connect } = open();
  expect(url).toBe('wss://stream.bybit.com/v5/public/linear');
  expect(handlers.ping).toBe('{"op":"ping"}');
  connect();
  connect();
  const subscribe = '{"op":"subscribe","args":["publicTrade.BTCUSDT"]}';
  expect(sent).toEqual([subscribe, subscribe]);
});

/** The answer to a subscription of an unknown topic, checked live on 2026-12-21. */
const REFUSED = JSON.stringify({
  success: false,
  ret_msg: 'error:handler not found,topic:publicTrade.NOSUCHUSDT',
  conn_id: 'dcbq529ef441edrfh7i0-6gayr',
  req_id: '',
  op: 'subscribe',
});

it('is connected only once the subscription is confirmed', () => {
  const { handlers } = open();
  expect([ACK, raw[1]!, REFUSED, stream[5]!].map(handlers.isSubscribed!)).toEqual([
    true,
    false,
    false,
    false,
  ]);
});

it('throws on a refused subscription, so that the socket restarts, and starts the next connection afresh', async () => {
  const { passed, connect, receive, answer } = open();
  connect();
  expect(() => receive(REFUSED)).toThrow('subscribe failed');
  expect(answers).toHaveLength(0);
  connect();
  receive(ACK, stream[5]!);
  await answer(latest);
  expect(passed).toEqual(idsOf(latest).map((id, i) => [id, i > 0]));
});

it('starts a connection with the latest trades and holds live trades back until they come', async () => {
  const { passed, connect, receive, answer } = open();
  connect();
  receive(ACK, raw[1]!);
  await vi.waitFor(() => expect(answers).toHaveLength(1));
  expect(vi.mocked(fetch).mock.lastCall![0]).toBe(
    'https://api.bybit.com/v5/market/recent-trade?category=linear&symbol=BTCUSDT&limit=1000',
  );
  // While REST answers, a trade it will have too and a newer one arrive.
  receive(stream[5]!, later);
  expect(passed).toEqual([]);
  await answer(latest);
  const ids = [...idsOf(latest), 'later'];
  expect(passed).toEqual(ids.map((id, i) => [id, i > 0]));
});

it('marks the first held trade when the latest trades from REST end before it', async () => {
  const { passed, connect, receive, answer } = open();
  connect();
  // REST lags behind the stream: its list ends before trade 87f61f07, which came before the first live one.
  receive(ACK, stream[5]!);
  await answer(latest.slice(3));
  const ids = idsOf(latest.slice(3));
  expect(passed.slice(0, ids.length)).toEqual(ids.map((id, i) => [id, i > 0]));
  expect(passed[ids.length]).toEqual(['a6070465-22bb-5488-abf3-386f6f6ba3ae', false]);
});

it('continues without a mark after a reconnection that the latest trades reach back past', async () => {
  const { passed, connect, receive, answer } = open();
  connect();
  receive(ACK);
  // The first connection began earlier, when REST ended three trades before its end now.
  await answer(latest.slice(3));
  receive(stream[4]!);
  connect();
  receive(ACK);
  await answer(latest);
  expect(passed).toEqual(idsOf(latest).map((id, i) => [id, i > 0]));
});

it('reports trades that the latest trades of a reconnection have and the stream never brought', async () => {
  const { passed, missed, connect, receive, answer } = open();
  connect();
  receive(ACK);
  // The first connection never got trade 60e306ee.
  await answer(latest.slice(3).filter((_, i) => i !== 1));
  connect();
  receive(ACK);
  await answer(latest);
  expect(missed).toEqual([[latest[5]!.execId, latest[3]!.execId]]);
  expect(passed.slice(-3)).toEqual(idsOf(latest.slice(0, 3)).map((id) => [id, true]));
});

it('marks the first new trade after a reconnection that the latest trades do not reach back past', async () => {
  const { passed, connect, receive, answer } = open();
  connect();
  receive(ACK);
  await answer(latest.slice(3));
  receive(stream[4]!);
  connect();
  receive(ACK);
  await answer(latest.slice(0, 2));
  const [newest, previous] = latest.map((trade) => trade.execId);
  expect(passed.slice(-3)).toEqual([
    ['87f61f07-f1d3-52a9-a9f1-4f0ddb4552c9', true],
    [previous, false],
    [newest, true],
  ]);
});

it('after a restart passes only the trades after the last stored one, as next', async () => {
  const { passed, connect, receive, answer } = open({
    id: '82c45118-9e21-5411-8e98-237639049caf',
    ts: 1797843446431,
  });
  connect();
  receive(ACK);
  await answer(latest);
  expect(passed).toEqual(idsOf(latest.slice(0, 3)).map((id) => [id, true]));
});

it('passes the held trades with a mark when REST fails', async () => {
  const { passed, connect, receive, answer } = open();
  connect();
  receive(ACK, stream[4]!, stream[5]!);
  await answer(new Error('offline'));
  expect(passed).toEqual([
    ['87f61f07-f1d3-52a9-a9f1-4f0ddb4552c9', false],
    ['a6070465-22bb-5488-abf3-386f6f6ba3ae', true],
  ]);
});

it('ignores latest trades that arrive after their connection was replaced or the stream closed', async () => {
  const { passed, connect, receive, answer, close } = open();
  connect();
  receive(ACK);
  connect();
  receive(ACK, stream[5]!);
  await vi.waitFor(() => expect(answers).toHaveLength(1));
  answers.shift()!(latest);
  await answer(latest.slice(0, 2));
  expect(passed).toEqual(idsOf(latest.slice(0, 2)).map((id, i) => [id, i > 0]));

  connect();
  receive(ACK);
  close();
  await vi.waitFor(() => expect(answers).toHaveLength(1));
  // The list has a trade newer than any passed, which an open connection would pass on.
  const newer = { ...latest[0]!, execId: 'newer', time: String(Number(latest[0]!.time) + 1) };
  await answerToTheEnd([newer, ...latest]);
  expect(passed).toHaveLength(2);
});

it('passes the held trades once when the subscription is answered twice', async () => {
  const { passed, connect, receive, answer } = open();
  connect();
  receive(ACK, ACK, stream[5]!);
  await vi.waitFor(() => expect(answers).toHaveLength(2));
  await answer(latest);
  await answerToTheEnd(latest);
  expect(passed).toEqual(idsOf(latest).map((id, i) => [id, i > 0]));
  // The second answer leaves the connection as it was: the next live trade continues without a hole.
  receive(later);
  expect(passed.at(-1)).toEqual(['later', true]);
  expect(console.error).not.toHaveBeenCalled();
});

it('marks the next trade instead of crashing when passing the trades of a new connection throws', async () => {
  const ids = idsOf(latest);
  const { passed, connect, receive, answer } = open(undefined, ids[1]);
  connect();
  receive(ACK, stream[5]!);
  await answer(latest);
  // The trades after the failed one were dropped, and the next live trade starts a hole.
  expect(passed).toEqual([
    [ids[0], false],
    [ids[1], true],
  ]);
  expect(console.error).toHaveBeenCalledWith(
    'Bybit BTCUSDT: passing the trades of a new connection failed',
    expect.any(Error),
  );
  receive(later);
  expect(passed.at(-1)).toEqual(['later', false]);
});
