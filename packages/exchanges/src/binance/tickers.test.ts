import { expect, it } from 'vitest';
import { toTickers } from './tickers.ts';

const price = (tickSize: string) => [
  { filterType: 'LOT_SIZE' },
  { filterType: 'PRICE_FILTER', tickSize },
];

it('keeps trading dollar tickers, the most traded first, one without a price too', () => {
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
    {
      symbol: 'NEWUSDT',
      base: 'NEW',
      contractSize: null,
      tickSize: 0.01,
      price: null,
      volumeUsd: null,
    },
  ]);
});

it('offers quarterly futures settled in dollars, the next quarter too', () => {
  // The turnover of a coin counts these too.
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
    quoteVolume: String(300 - 100 * i),
  }));
  const tickers = toTickers(symbols, stats);
  expect(tickers.map((item) => [item.symbol, item.volumeUsd, item.isCrypto])).toEqual([
    ['PERPETUAL', 300, true],
    ['CURRENT_QUARTER', 200, true],
    ['NEXT_QUARTER', 100, true],
  ]);
  expect(tickers.map(({ contractSize }) => contractSize)).toEqual([null, null, null]);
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
  const symbols = [symbol('COINUSDT', 'COIN'), symbol('STOCKUSDT', 'EQUITY'), symbol('UNTOLDUSDT')];
  const stats = symbols.map(({ symbol: name }) => ({
    symbol: name,
    lastPrice: '10',
    quoteVolume: '10',
  }));
  expect(toTickers(symbols, stats).map(({ isCrypto }) => isCrypto)).toEqual([
    true,
    false,
    undefined,
  ]);
});

it('tells what is missing from an answer apart from zero', () => {
  const symbol = (name: string) => ({
    ...{ symbol: name, baseAsset: 'BTC', quoteAsset: 'USDT', status: 'TRADING' },
    filters: price('0.1'),
  });
  const symbols = ['NEVER', 'EMPTY', 'UNTOLD', 'NONE'].map(symbol);
  const stats = [
    { symbol: 'NEVER', lastPrice: '0.0', quoteVolume: '0' }, // listed, not traded yet
    { symbol: 'EMPTY', lastPrice: '', quoteVolume: '' },
    { symbol: 'UNTOLD', lastPrice: '10', quoteVolume: '' },
    { symbol: 'NONE', lastPrice: '10', quoteVolume: '0' },
  ];
  const told = toTickers(symbols, stats).map((item) => [item.symbol, item.price, item.volumeUsd]);
  expect(told).toEqual([
    ['NEVER', null, 0],
    ['NONE', 10, 0],
    ['EMPTY', null, null],
    ['UNTOLD', 10, null],
  ]);
  const [untold] = toTickers([{ ...symbol('NEVER'), filters: [] }], stats);
  expect(untold!.tickSize).toBeNull();
});
