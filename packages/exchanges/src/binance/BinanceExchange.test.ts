import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { noArchives } from '../testing/noArchives.ts';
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
  const close = new BinanceExchange('usdm', noArchives).openStream(
    BTC,
    {
      onTrade: (trade, isNext) => got.push([trade.id, isNext]),
      onMissed: () => {},
      onState: () => {},
    },
    after,
  );
  const receive = (...ids: number[]) =>
    ids.forEach((id) => FakeSocket.all[0]!.onmessage!({ data: aggTrade(id) }));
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
