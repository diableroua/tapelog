import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { settle } from '../testing/fakeTime.ts';
import { OkxExchange } from './OkxExchange.ts';

const BTC = { symbol: 'BTC-USDT-SWAP', contractSize: 0.01 };
const STREAM = readFileSync(join(import.meta.dirname, 'fixtures', 'stream.txt'), 'utf8')
  .trim()
  .split('\n');

/** Lets the test play the server. */
class FakeSocket {
  static all: FakeSocket[] = [];

  sent: string[] = [];

  onopen: (() => void) | undefined;

  onmessage: ((event: { data: string }) => void) | undefined;

  onclose: ((event: { code: number; reason: string }) => void) | undefined;

  url: string;

  constructor(url: string) {
    this.url = url;
    FakeSocket.all.push(this);
  }

  send(message: string) {
    this.sent.push(message);
  }

  close() {}
}

beforeEach(() => {
  FakeSocket.all = [];
  vi.stubGlobal('WebSocket', FakeSocket);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const trade = (id: number) =>
  JSON.stringify({
    arg: { channel: 'trades-all', instId: BTC.symbol },
    data: [
      {
        instId: BTC.symbol,
        tradeId: String(id),
        px: '45381.4',
        sz: '1',
        side: 'sell',
        ts: '1',
        source: '0',
      },
    ],
  });

function openStream(after?: { id: number; ts: number }) {
  const got: [number | string, boolean][] = [];
  const close = new OkxExchange().openStream(
    BTC,
    {
      onTrade: ({ id }, isNext) => got.push([id, isNext]),
      onMissed: () => {},
      onState: () => {},
    },
    after,
  );
  const socket = FakeSocket.all[0]!;
  socket.onopen!();
  const receive = (...messages: string[]) =>
    messages.forEach((data) => socket.onmessage!({ data }));
  return { got, close, socket, receive };
}

it('subscribes to every fill, ignores pongs and acks, and restarts the socket on an error', async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { got, close, socket, receive } = openStream();
  expect(socket.url).toBe('wss://ws.okx.com:443/ws/v5/business');
  expect(socket.sent).toEqual([
    JSON.stringify({ op: 'subscribe', args: [{ channel: 'trades-all', instId: BTC.symbol }] }),
  ]);
  receive(...STREAM);
  expect(got).toEqual([
    [3329703335, false],
    [3329703336, true],
    [3329703337, true],
  ]);
  // The error of a failed subscription (60018) is the last message: it restarts the socket.
  expect(console.error).toHaveBeenCalledOnce();
  expect(String(vi.mocked(console.error).mock.calls[0]![1])).toContain('60018');
  await vi.advanceTimersByTimeAsync(1000);
  expect(FakeSocket.all).toHaveLength(2);
  close();
});

it('is connected only from the subscription ack, not from trades or pongs before it', () => {
  const states: boolean[] = [];
  new OkxExchange().openStream(BTC, {
    onTrade: () => {},
    onMissed: () => {},
    onState: (state) => states.push(state),
  });
  const socket = FakeSocket.all[0]!;
  socket.onopen!();
  for (const data of [STREAM[0]!, 'pong']) socket.onmessage!({ data });
  expect(states).toEqual([]);
  socket.onmessage!({ data: STREAM[2]! });
  expect(states).toEqual([true]);
});

it('marks a trade after a jump in ids as not next, and drops repeated ones', () => {
  const { got, close, receive } = openStream();
  receive(trade(10), trade(11), trade(11), trade(9), trade(15), trade(16));
  expect(got).toEqual([
    [10, false],
    [11, true],
    [15, false],
    [16, true],
  ]);
  close();
});

it('after a restart drops the stored trades and continues the last one', () => {
  const { got, close, receive } = openStream({ id: 10, ts: 1 });
  receive(trade(9), trade(10), trade(11), trade(12));
  expect(got).toEqual([
    [11, true],
    [12, true],
  ]);
  close();
});

it('continues the ids on a new connection', async () => {
  vi.useFakeTimers();
  const { got, close, socket } = openStream();
  socket.onmessage!({ data: trade(10) });
  socket.onclose!({ code: 1006, reason: '' });
  // The first reconnection waits up to 1 s.
  await vi.advanceTimersByTimeAsync(1000);
  const next = FakeSocket.all[1]!;
  next.onopen!();
  next.onmessage!({ data: trade(10) });
  next.onmessage!({ data: trade(11) });
  expect(next.sent).toEqual(socket.sent);
  expect(got).toEqual([
    [10, false],
    [11, true],
  ]);
  close();
});

it('fills a hole of 1 h across 16:00 UTC, where an archive day ends, from REST alone', async () => {
  const start = Date.parse('2026-12-21T15:15:00Z');
  const minute = 60_000;
  vi.useFakeTimers({ now: start + 120 * minute });
  const requests: string[] = [];
  // history-trades with type=1: the newest of the trades below an id, newest first. Trade i is at minute i.
  vi.stubGlobal('fetch', async (url: string) => {
    requests.push(url);
    const top = Math.min(Number(new URL(url).searchParams.get('after')), 100) - 1;
    const data = Array.from({ length: top }, (_, i) => ({
      tradeId: String(top - i),
      px: '45000',
      sz: '2',
      side: 'buy',
      ts: String(start + (top - i) * minute),
    }));
    return Response.json({ code: '0', msg: '', data });
  });
  const loading = new OkxExchange().loadHole(BTC, {
    after: { id: 1, ts: start + minute },
    before: { id: 61, ts: start + 61 * minute },
  });
  const trades = (await settle(Array.fromAsync(loading))).flat();
  expect(trades.map(({ id }) => id)).toEqual(Array.from({ length: 59 }, (_, i) => i + 2));
  expect(trades[0]).toEqual({ id: 2, ts: start + 2 * minute, price: 45000, qty: 0.02, side: 1 });
  const rest = 'https://www.okx.com/api/v5/market/history-trades?instId=BTC-USDT-SWAP&type=1&';
  expect(requests).not.toEqual([]);
  expect(requests.filter((url) => !url.startsWith(rest))).toEqual([]);
});
