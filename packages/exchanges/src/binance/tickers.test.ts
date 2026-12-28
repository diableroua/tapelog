import { expect, it } from 'vitest';
import { toTickers } from './tickers.ts';

const price = (tickSize: string) => [
  { filterType: 'LOT_SIZE' },
  { filterType: 'PRICE_FILTER', tickSize },
];

it('keeps trading dollar tickers, the most traded first', () => {
  const symbol = (name: string, baseAsset: string, quoteAsset: string, status = 'TRADING') => ({
    symbol: name,
    baseAsset,
    quoteAsset,
    status,
    filters: price('0.01000000'),
  });
  const stats = ['ETHUSDC', 'BTCUSDT', 'BTCTRY', 'OLDUSDT'].map((name, i) => ({
    symbol: name,
    lastPrice: '10.50',
    volume: '7',
    quoteVolume: String(100 * (i + 1)),
  }));
  const symbols = [
    symbol('ETHUSDC', 'ETH', 'USDC'),
    symbol('BTCUSDT', 'BTC', 'USDT'),
    symbol('BTCTRY', 'BTC', 'TRY'),
    symbol('OLDUSDT', 'OLD', 'USDT', 'BREAK'),
    symbol('NEWUSDT', 'NEW', 'USDT'), // has not traded yet
  ];
  expect(toTickers(symbols, stats)).toEqual([
    {
      symbol: 'BTCUSDT',
      base: 'BTC',
      contractSize: null,
      tickSize: 0.01,
      price: 10.5,
      volumeUsd: 200,
    },
    {
      symbol: 'ETHUSDC',
      base: 'ETH',
      contractSize: null,
      tickSize: 0.01,
      price: 10.5,
      volumeUsd: 100,
    },
  ]);
});

it('reads contracts of coin-settled futures', () => {
  const symbol = (name: string, contractType: string) => ({
    symbol: name,
    baseAsset: 'BTC',
    quoteAsset: 'USD',
    contractStatus: 'TRADING',
    contractType,
    contractSize: 100,
    filters: price('0.1'),
  });
  const stats = ['BTCUSD_PERP', 'BTCUSD_270326'].map((name) => ({
    symbol: name,
    lastPrice: '46494.8',
    volume: '3545147',
  }));
  const symbols = [symbol('BTCUSD_PERP', 'PERPETUAL'), symbol('BTCUSD_270326', 'NEXT_QUARTER')];
  expect(toTickers(symbols, stats)).toEqual([
    {
      symbol: 'BTCUSD_PERP',
      base: 'BTC',
      contractSize: 100,
      tickSize: 0.1,
      price: 46494.8,
      volumeUsd: 354_514_700,
    },
  ]);
});

it('offers quarterly futures settled in dollars, the next quarter too', () => {
  // Only for coin-settled futures the next quarter has no history. The turnover of a coin counts these too.
  const symbols = ['PERPETUAL', 'CURRENT_QUARTER', 'NEXT_QUARTER'].map((contractType) => ({
    symbol: contractType,
    baseAsset: 'BTC',
    quoteAsset: 'USDT',
    status: 'TRADING',
    contractType,
    underlyingType: 'COIN',
    filters: price('0.1'),
  }));
  const stats = symbols.map(({ symbol }, i) => ({
    symbol,
    lastPrice: '50000',
    volume: '1',
    quoteVolume: String(300 - 100 * i),
  }));
  const tickers = toTickers(symbols, stats);
  expect(tickers.map(({ base, volumeUsd, isCrypto }) => [base, volumeUsd, isCrypto])).toEqual([
    ['BTC', 300, true],
    ['BTC', 200, true],
    ['BTC', 100, true],
  ]);
});

it('tells crypto from stocks by the underlying, when the exchange names it', () => {
  const symbol = (name: string, underlyingType?: string) => ({
    symbol: name,
    baseAsset: name,
    quoteAsset: 'USDT',
    status: 'TRADING',
    ...(underlyingType && { underlyingType }),
    filters: price('0.01'),
  });
  const symbols = [symbol('COINUSDT', 'COIN'), symbol('STOCKUSDT', 'EQUITY'), symbol('SPOTUSDT')];
  const stats = symbols.map(({ symbol: name }) => ({
    symbol: name,
    lastPrice: '10',
    volume: '1',
    quoteVolume: '10',
  }));
  expect(toTickers(symbols, stats).map(({ isCrypto }) => isCrypto)).toEqual([
    true,
    false,
    undefined,
  ]);
});
