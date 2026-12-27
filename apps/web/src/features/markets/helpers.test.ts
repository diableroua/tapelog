import { expect, it } from 'vitest';
import type { Market, MarketType, Ticker, Venue } from '../../api';
import {
  defaultTicker,
  exchangesOf,
  findCoins,
  findTickers,
  marketOf,
  recordedOf,
  unionOfBases,
  stopTexts,
} from './helpers';

const ticker = (symbol: string, base: string, volumeUsd: number) =>
  ({ symbol, base, volumeUsd, tickSize: 1, price: 1, contractSize: null }) as Ticker;
const market = (
  id: number,
  exchange: string,
  type: MarketType,
  base: string,
  symbol = `${base}USDT`,
) => ({ id, exchange, type, base, symbol }) as Market;

it('puts recorded tickers first, then matches from the start, then by volume', () => {
  const tickers = [
    ticker('WBTCUSDT', 'WBTC', 900),
    ticker('BTCUSDC', 'BTC', 500),
    ticker('BTCUSDT', 'BTC', 800),
    ticker('BTCUSD1', 'BTC', 1000),
    ticker('ETHUSDT', 'ETH', 9000),
  ];
  const found = findTickers(tickers, ['BTCUSDC'], ' btc');
  expect(found.map((option) => option.value)).toEqual([
    'BTCUSDC',
    'BTCUSD1',
    'BTCUSDT',
    'WBTCUSDT',
  ]);
  expect(found[0]!.note).toBe('recording · 500 / 24h');
  expect(findTickers([], ['BTCUSDC'], '')).toEqual([{ value: 'BTCUSDC', note: 'recording' }]);
});

it('offers the ticker of the coin that trades most', () => {
  const tickers = [
    ticker('BTCUSDC', 'BTC', 500),
    ticker('BTCUSDT', 'BTC', 800),
    ticker('ETHUSDT', 'ETH', 9000),
  ];
  expect(defaultTicker(tickers, 'BTC')?.symbol).toBe('BTCUSDT');
  expect(defaultTicker(tickers, 'SOL')).toBeUndefined();
  expect(defaultTicker([], 'BTC')).toBeUndefined();
});

it('joins the coins of all venues, counting each exchange once', () => {
  const binance = [
    ticker('BTCUSDT', 'BTC', 800),
    ticker('BTCUSDC', 'BTC', 200),
    ticker('ETHUSDT', 'ETH', 300),
  ];
  const bybit = [ticker('BTCUSDT', 'BTC', 500), ticker('1000PEPEUSDT', '1000PEPE', 50)];
  const coins = unionOfBases([binance, undefined, bybit], ['SOL', 'ETH']);
  expect(coins).toEqual([
    { name: 'BTC', volumeUsd: 1500, isRecorded: false, exchanges: 2 },
    { name: 'ETH', volumeUsd: 300, isRecorded: true, exchanges: 1 },
    { name: '1000PEPE', volumeUsd: 50, isRecorded: false, exchanges: 1 },
    { name: 'SOL', volumeUsd: 0, isRecorded: true, exchanges: 0 },
  ]);
  expect(findCoins(coins, 'e').map((option) => option.value)).toEqual(['ETH', '1000PEPE']);
  expect(findCoins(coins, '')[0]).toEqual({
    value: 'ETH',
    note: 'recording · 300 / 24h · 1 exch.',
  });
});

it('shows the chosen ticker of a coin, else the first recorded one', () => {
  const markets = [
    market(0, 'Binance', 'usdm', 'BTC'),
    market(1, 'Binance', 'usdm', 'BTC', 'BTCUSDC'),
    market(2, 'Binance', 'spot', 'BTC'),
    market(3, 'Bybit', 'usdm', 'BTC'),
  ];
  const coin = { type: 'usdm', base: 'BTC' } as const;
  expect(marketOf(markets, 'Binance', coin, 1)).toBe(markets[1]);
  expect(marketOf(markets, 'Binance', coin, 3)).toBe(markets[0]);
  expect(marketOf(markets, 'Binance', coin, undefined)).toBe(markets[0]);
  expect(marketOf(markets, 'OKX', coin, undefined)).toBeUndefined();
});

it('lists the exchanges of a type and those with recorded tickers of it', () => {
  const venues: Venue[] = [
    { exchange: 'Binance', type: 'usdm' },
    { exchange: 'Bybit', type: 'usdm' },
    { exchange: 'Binance', type: 'spot' },
  ];
  const markets = [
    market(0, 'OKX', 'usdm', 'BTC'),
    market(1, 'Bybit', 'usdm', 'ETH'),
    market(2, 'OKX', 'spot', 'BTC'),
  ];
  expect(exchangesOf(venues, markets, 'usdm')).toEqual(['Binance', 'Bybit', 'OKX']);
  expect(exchangesOf(venues, [], 'coinm')).toEqual([]);
});

it('finds coins: recorded first, then matches from the start, then by volume, at most 50', () => {
  const coin = (name: string, volumeUsd: number, isRecorded = false) => ({
    name,
    volumeUsd,
    isRecorded,
    exchanges: 2,
  });
  const coins = [
    coin('WBTC', 900),
    coin('BTCDOM', 100),
    coin('BTC', 800),
    coin('SBTC', 1, true),
    coin('ETH', 5000),
  ];
  expect(findCoins(coins, ' btc ').map((option) => option.value)).toEqual([
    'SBTC',
    'BTC',
    'BTCDOM',
    'WBTC',
  ]);
  expect(findCoins(coins, 'wbtc')).toEqual([{ value: 'WBTC', note: '900 / 24h · 2 exch.' }]);
  expect(findCoins(coins, 'xyz')).toEqual([]);
  const many = Array.from({ length: 60 }, (_, i) => coin(`C${i}`, i));
  expect(findCoins(many, 'c')).toHaveLength(50);
});

it('lists the recorded tickers of a coin on an exchange', () => {
  const markets = [
    market(0, 'Binance', 'usdm', 'BTC'),
    market(1, 'Binance', 'usdm', 'BTC', 'BTCUSDC'),
    market(2, 'Binance', 'spot', 'BTC'),
    market(3, 'Bybit', 'usdm', 'BTC'),
    market(4, 'Binance', 'usdm', 'ETH'),
  ];
  const coin = { type: 'usdm', base: 'BTC' } as const;
  expect(recordedOf(markets, 'Binance', coin).map(({ id }) => id)).toEqual([0, 1]);
  expect(recordedOf(markets, 'OKX', coin)).toEqual([]);
});

it('says how long the data of a stopped ticker stays', () => {
  expect(stopTexts('BTCUSDT', 'Binance')).toEqual({
    question:
      'Stop recording BTCUSDT on Binance? Stored data is deleted as it gets older than 7 days, marks stay.',
    hint: 'Stop recording BTCUSDT. Stored data is deleted as it gets older than 7 days, marks stay',
  });
});
