import { DAY } from '@tapelog/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settle } from '../testing/fakeTime.ts';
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

it('takes the history of a spot ticker from its first trade, numbered from 0, when days before have no archive', async () => {
  // Noon of 2026-12-22: spot REST reaches back 700 days, to noon of 2024-12-22.
  const now = Date.parse('2026-12-22T12:00:00Z');
  vi.useFakeTimers({ now });
  try {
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
    const loading = Array.fromAsync(new BinanceExchange('spot', noArchives).loadHole(BTC, hole));
    const trades = (await settle(loading)).flat();
    expect(trades.map((trade) => trade.id)).toEqual([0, 1, 2]);
    // Days older than about 2 years are passed without asking REST: it is first asked from the first midnight
    // within 700 days, 699.5 days before now.
    const startTime = new URL(
      vi
        .mocked(fetch)
        .mock.calls.find(([url]) => String(url).includes('/aggTrades?'))![0] as string,
    ).searchParams.get('startTime');
    expect(Number(startTime)).toBe(now - 699.5 * DAY);
  } finally {
    vi.useRealTimers();
  }
});

describe('history of a futures ticker listed after the hole starts', () => {
  /** Noon of 2026-12-22. REST of futures reaches back 2 days, so 2026-12-20 12:00. */
  const NOW = Date.parse('2026-12-22T12:00:00Z');
  /** Listed at 10:00 of 2026-12-21, inside the REST depth; days before it have no archive. */
  const LISTED = Date.parse('2026-12-21T10:00:00Z');
  const hole = (firstId: number) => ({
    after: undefined,
    fromTs: NOW - 5 * DAY,
    before: { id: firstId + 3, ts: LISTED + 3 * 60_000 },
  });

  beforeEach(() => vi.useFakeTimers({ now: NOW }));
  afterEach(() => vi.useRealTimers());

  /** A server whose ticker has trades from firstId on, one a minute; archives and checksums are not published. */
  function serve(firstId: number) {
    const rows = [0, 1, 2].map((i) => ({
      a: firstId + i,
      p: '7.56',
      q: '1',
      T: LISTED + i * 60_000,
      m: false,
    }));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (!url.includes('/aggTrades?')) return new Response(null, { status: 404 });
        const params = new URL(url).searchParams;
        const fromId = params.get('fromId');
        const startTime = params.get('startTime');
        if (fromId !== null) return Response.json(rows.filter((row) => row.a >= Number(fromId)));
        return Response.json(rows.filter((row) => row.T >= Number(startTime)));
      }),
    );
  }
  const load = (type: 'usdm' | 'coinm', firstId: number) =>
    settle(Array.fromAsync(new BinanceExchange(type, noArchives).loadHole(BTC, hole(firstId))));

  // docs/exchanges.md, Binance futures: the first trade of a ticker has id 1, on spot id 0.
  it.each(['usdm', 'coinm'] as const)('on %s starts from a first trade with id 1', async (type) => {
    serve(1);
    expect((await load(type, 1)).flat().map((trade) => trade.id)).toEqual([1, 2, 3]);
  });

  it('refuses a first trade with id 0, which on futures does not prove the start', async () => {
    serve(0);
    await expect(load('usdm', 0)).rejects.toThrow('Binance has no archive for this history');
  });

  it('refuses to start after days without an archive when the trades found are not the first', async () => {
    serve(2);
    await expect(load('usdm', 2)).rejects.toThrow('Binance has no archive for this history');
  });
});
