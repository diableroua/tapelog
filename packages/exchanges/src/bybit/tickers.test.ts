import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { settle } from '../testing/fakeTime.ts';
import { BybitExchange } from './BybitExchange.ts';
import { readFixture } from './fixtures/readFixture.ts';
import { toTickers, type RawInstrument, type RawTicker } from './tickers.ts';

// Fake time also drops what a test leaves waiting, so that its requests cannot reach the next test's fetch.
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('offers trading USDT perpetuals, reading every page of instruments', async () => {
  const instruments = readFixture<{ result: { list: RawInstrument[] } }>('instruments-info.json')
    .result.list;
  const tickers = readFixture<{ result: { list: RawTicker[] } }>('tickers.json').result.list;
  const closed = {
    ...instruments.find((i) => i.symbol === 'BTCUSDT')!,
    symbol: 'OLDUSDT',
    status: 'Closed',
  };
  const cursor = 'first%3D1000000MOGUSDT%26last%3D10000NEXUSDT';
  const pages: Record<string, object> = {
    'instruments-info?category=linear&limit=1000': {
      list: instruments.slice(0, 2),
      nextPageCursor: cursor,
    },
    [`instruments-info?category=linear&limit=1000&cursor=${cursor}`]: {
      list: [...instruments.slice(2), closed],
      nextPageCursor: '',
    },
    'tickers?category=linear': {
      list: [...tickers, { symbol: 'OLDUSDT', lastPrice: '1', turnover24h: '9e12' }],
    },
  };
  vi.mocked(fetch).mockImplementation(async (url) => {
    const result = pages[String(url).replace('https://api.bybit.com/v5/market/', '')];
    return result
      ? Response.json({ retCode: 0, retMsg: 'OK', result })
      : new Response('', { status: 404 });
  });
  // USDC perpetuals (BTCPERP) and dated futures (BTCUSDT-01JAN27) are left out.
  expect(await settle(new BybitExchange().listTickers())).toEqual([
    {
      symbol: 'BTCUSDT',
      base: 'BTC',
      contractSize: null,
      tickSize: 0.1,
      price: 45070.9,
      volumeUsd: 4342109496.2998,
    },
    {
      symbol: '1000BONKUSDT',
      base: '1000BONK',
      contractSize: null,
      tickSize: 0.000001,
      price: 0.00192,
      volumeUsd: 2581921.8474,
    },
  ]);
});

it('puts a multiplier that follows the name of the coin in front of it', () => {
  const names = ['SHIB1000', '1000BONK', 'US100', 'H100'];
  const instruments = names.map((name) => ({
    symbol: `${name}USDT`,
    contractType: 'LinearPerpetual',
    status: 'Trading',
    baseCoin: name,
    quoteCoin: 'USDT',
    priceFilter: { tickSize: '0.000001' },
  }));
  const tickers = names.map((name, i) => ({
    symbol: `${name}USDT`,
    lastPrice: '0.003044',
    turnover24h: String(names.length - i),
  }));
  expect(toTickers(instruments, tickers).map(({ symbol, base }) => [symbol, base])).toEqual([
    ['SHIB1000USDT', '1000SHIB'],
    ['1000BONKUSDT', '1000BONK'],
    ['US100USDT', 'US100'],
    ['H100USDT', 'H100'],
  ]);
});

it('lists a trading perpetual without a price as one whose price is unknown', () => {
  const instruments = readFixture<{ result: { list: RawInstrument[] } }>('instruments-info.json')
    .result.list;
  const tickers = [{ symbol: '1000BONKUSDT', lastPrice: '0.002', turnover24h: '' }];
  const told = toTickers(instruments, tickers).map((item) => [
    item.symbol,
    item.price,
    item.volumeUsd,
  ]);
  expect(told.sort()).toEqual([
    ['1000BONKUSDT', 0.002, null],
    ['BTCUSDT', null, null],
  ]);
  const untold = toTickers(
    instruments.map((item) => ({ ...item, priceFilter: { tickSize: '' } })),
    tickers,
  );
  expect(untold.map((item) => item.tickSize)).toEqual([null, null]);
});

it('passes on an error answer', async () => {
  vi.mocked(fetch).mockResolvedValue(
    Response.json({ retCode: 10001, retMsg: 'params error', result: {} }),
  );
  await expect(settle(new BybitExchange().listTickers())).rejects.toThrow(
    'Bybit REST 10001 params error',
  );
});

it('tries a request again after a server error', async () => {
  let failures = 1;
  vi.mocked(fetch).mockImplementation(async (url) => {
    if (String(url).includes('/tickers') && failures-- > 0)
      return new Response('', { status: 503 });
    return Response.json({ retCode: 0, retMsg: 'OK', result: { list: [] } });
  });
  expect(await settle(new BybitExchange().listTickers())).toEqual([]);
  expect(fetch).toHaveBeenCalledTimes(3);
});

it('tries a request again when Bybit answers that it is busy', async () => {
  let failures = 2;
  vi.mocked(fetch).mockImplementation(async (url) => {
    if (String(url).includes('/tickers') && failures-- > 0) {
      return Response.json({
        retCode: failures ? 10006 : 10016,
        retMsg: 'Too many visits',
        result: {},
      });
    }
    return Response.json({ retCode: 0, retMsg: 'OK', result: { list: [] } });
  });
  expect(await settle(new BybitExchange().listTickers())).toEqual([]);
  expect(fetch).toHaveBeenCalledTimes(4);
});
