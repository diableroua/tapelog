import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { settle } from '../testing/fakeTime.ts';
import { OkxRest } from './rest.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/**
 * Plays history-trades as checked live on 2026-12-21, for trades 1 to newest, trade i at i s: with type=1, `after`
 * returns the trades below an id, newest first.
 */
function serve(newest: number) {
  const fetch = vi.fn(async (url: string) => {
    const params = new URL(url).searchParams;
    const top = Math.min(Number(params.get('after')) - 1, newest);
    const ids = Array.from({ length: Number(params.get('limit')) }, (_, i) => top - i).filter(
      (id) => id >= 1,
    );
    const data = ids.map((id) => ({
      tradeId: String(id),
      px: '10',
      sz: '3',
      side: 'buy',
      ts: String(id * 1000),
    }));
    return Response.json({ code: '0', msg: '', data });
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
const ids = (trades: { id: number }[]) => trades.map((trade) => trade.id);

it('gives 800 trades from an id on, oldest first, in coins', async () => {
  const fetch = serve(5000);
  const trades = await settle(new OkxRest().tradesFrom('BTC-USDT-SWAP', 0.01, 1001));
  expect(ids(trades)).toEqual(range(1001, 1800));
  expect(trades[0]).toEqual({ id: 1001, ts: 1_001_000, price: 10, qty: 0.03, side: 1 });
  expect(fetch).toHaveBeenCalledTimes(8);
});

it('stops at the newest trade without repeating it', async () => {
  serve(1250);
  expect(ids(await settle(new OkxRest().tradesFrom('BTC-USDT-SWAP', 0.01, 1001)))).toEqual(
    range(1001, 1250),
  );
  // Past the newest trade the newest ones come back, all below the id asked for.
  serve(1250);
  expect(await settle(new OkxRest().tradesFrom('BTC-USDT-SWAP', 0.01, 1251))).toEqual([]);
});

it('tries again after a server error', async () => {
  const fetch = serve(1250);
  fetch.mockImplementationOnce(async () => new Response(null, { status: 503 }));
  expect(ids(await settle(new OkxRest().tradesFrom('BTC-USDT-SWAP', 0.01, 1201)))).toEqual(
    range(1201, 1250),
  );
  // One of the 8 pages failed once.
  expect(fetch).toHaveBeenCalledTimes(9);
});

it('gives up at once on an error code', async () => {
  const fetch = serve(1250);
  fetch.mockImplementation(async () =>
    Response.json({ code: '51000', msg: 'Parameter instId error', data: [] }),
  );
  const request = new OkxRest().get('market/history-trades', { instId: 'NOPE' });
  await expect(settle(request)).rejects.toThrow('OKX REST 51000: Parameter instId error');
  expect(fetch).toHaveBeenCalledOnce();
});

it('tries again when the systems are busy or the rate is exceeded, though the status is 200', async () => {
  const fetch = serve(1250);
  const busy = (code: string) => async () =>
    Response.json({ code, msg: 'Systems are busy', data: [] });
  fetch.mockImplementationOnce(busy('50013')).mockImplementationOnce(busy('50011'));
  expect(ids(await settle(new OkxRest().tradesFrom('BTC-USDT-SWAP', 0.01, 1201)))).toEqual(
    range(1201, 1250),
  );
  expect(fetch).toHaveBeenCalledTimes(10);
});
