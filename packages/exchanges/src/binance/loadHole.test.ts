import { HOUR, MINUTE } from '@tapelog/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { settle } from '../testing/fakeTime.ts';
import { noArchives } from '../testing/noArchives.ts';
import { BinanceExchange } from './BinanceExchange.ts';

/** Of yesterday. */
const START = Date.parse('2026-12-21T23:15:00Z');

beforeEach(() => vi.useFakeTimers({ now: START + 2 * HOUR }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('fills a hole of 1 h across midnight from REST, without a request for an archive', async () => {
  const requests: string[] = [];
  /** One trade a minute, trade i at minute i. */
  const rows = Array.from({ length: 100 }, (_, i) => ({
    a: i,
    p: '45000',
    q: '1',
    T: START + i * MINUTE,
    m: false,
  }));
  vi.stubGlobal('fetch', async (url: string) => {
    requests.push(url);
    if (!url.includes('/aggTrades?')) return new Response(null, { status: 404 });
    const fromId = Number(new URL(url).searchParams.get('fromId'));
    return Response.json(rows.slice(fromId, fromId + 40));
  });
  const loading = new BinanceExchange('usdm', noArchives).loadHole(
    { symbol: 'BTCUSDT', contractSize: null },
    { after: { id: 0, ts: START }, before: { id: 60, ts: START + HOUR } },
  );
  const trades = (await settle(Array.fromAsync(loading))).flat();
  expect(trades.map(({ id }) => id)).toEqual(Array.from({ length: 59 }, (_, i) => i + 1));
  const rest = 'https://fapi.binance.com/fapi/v1/aggTrades?symbol=BTCUSDT&limit=1000&fromId=';
  expect(requests).toEqual([`${rest}1`, `${rest}41`]);
});
