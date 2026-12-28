import { expect, it } from 'vitest';
import type { Market, MarketType, Ticker, Venue } from '../../api';
import {
  absenceOfCoin,
  checkTexts,
  defaultTicker,
  exchangesOf,
  findCoins,
  findRecordedCoins,
  findTickers,
  isChosenByTurnover,
  liveIdsOf,
  noCoinText,
  marketOf,
  recordedOf,
  unionOfBases,
  unitNote,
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

it('offers the recorded USD-M coins: from the start of the name first, then by turnover', () => {
  const markets = [
    market(0, 'Binance', 'usdm', 'BTC'),
    market(1, 'Binance', 'usdm', 'BTC', 'BTCUSDC'),
    market(2, 'OKX', 'usdm', 'BTC'),
    market(3, 'Binance', 'usdm', 'WBTC'),
    market(6, 'Bybit', 'usdm', 'BTCX'), // the turnover of this one is not known
    market(4, 'Binance', 'usdm', 'BTCDOM'),
    market(5, 'Binance', 'usdm', 'ETH'),
    market(7, 'Binance', 'spot', 'BTCS'), // not a USD-M coin
  ];
  const coins = [
    { base: 'BTC', volumeUsd: 152_000_000 },
    { base: 'WBTC', volumeUsd: 900_000_000 },
    { base: 'BTCDOM', volumeUsd: 0 },
    { base: 'ETH', volumeUsd: 500_000_000 },
    { base: 'SOL', volumeUsd: 300_000_000 }, // chosen, but not recorded
  ];
  // BTC has three tickers on two exchanges. A turnover of zero is known, that of BTCX is not.
  expect(findRecordedCoins(markets, coins, ' btc ')).toEqual([
    { value: 'BTC', note: '152M / 24h · 2 exch.' },
    { value: 'BTCDOM', note: '0 / 24h · 1 exch.' },
    { value: 'BTCX', note: '1 exch.' },
    { value: 'WBTC', note: '900M / 24h · 1 exch.' },
  ]);
  expect(findRecordedCoins(markets, coins, '').map((option) => option.value)).toEqual([
    'WBTC',
    'ETH',
    'BTC',
    'BTCDOM',
    'BTCX',
  ]);
  expect(findRecordedCoins(markets, [], 'eth')).toEqual([{ value: 'ETH', note: '1 exch.' }]);
  expect(findRecordedCoins(markets, coins, 'sol')).toEqual([]);
});

it('says what failed in the last check of the coins, and since when no check was complete', () => {
  const errors = ['OKX: timeout', 'Bybit: the list of tickers is empty'];
  const failed = 'OKX: timeout; Bybit: the list of tickers is empty';
  const at = (day: number) => new Date(2026, 11, day, 9, 0).getTime();
  expect(checkTexts({ coins: [], checkedTs: at(28), errors: [] })).toBeNull();
  expect(checkTexts({ coins: [], checkedTs: null, errors: [] })).toBeNull();
  expect(checkTexts({ coins: [], checkedTs: at(28), errors })).toBe(
    `No complete check of the coins since 28.12 09:00: ${failed}`,
  );
  expect(checkTexts({ coins: [], checkedTs: at(26), errors })).toBe(
    `No complete check of the coins since 26.12 09:00: ${failed}`,
  );
  expect(checkTexts({ coins: [], checkedTs: null, errors })).toBe(
    `No complete check of the coins since the start of the service: ${failed}`,
  );
});

it('names the first five errors of a check and counts the others', () => {
  const textOf = (count: number) =>
    checkTexts({
      coins: [],
      checkedTs: null,
      errors: Array.from({ length: count }, (_, i) => `e${i + 1}`),
    });
  const start = 'No complete check of the coins since the start of the service: e1; e2; e3; e4; e5';
  expect(textOf(5)).toBe(start);
  expect(textOf(7)).toBe(`${start}; and 2 more`);
});

it('tells why no recorded coin is offered', () => {
  const markets = [market(0, 'Binance', 'usdm', 'BTC')];
  expect(noCoinText(markets, undefined)).toBe('Loading…');
  expect(noCoinText(markets, [])).toBe('No such coin');
  expect(noCoinText([market(1, 'Binance', 'spot', 'BTC')], [])).toBe('Nothing is recorded yet');
});

it('names the markets of the live status as one value, whatever their order', () => {
  const idsOf = (...ids: number[]) =>
    liveIdsOf({ isReported: true, status: ids.map((id) => ({ market: id })) });
  expect(idsOf(10, 2)).toBe(idsOf(2, 10));
  expect(idsOf(2)).not.toBe(idsOf(10));
  // Before the first message of the stream nothing is known. After it, no market is an answer too.
  expect(liveIdsOf({ isReported: false, status: [] })).toBeNull();
  expect(idsOf()).toBe('');
});

it('chooses only the USD-M tickers by turnover', () => {
  expect((['spot', 'usdm', 'coinm'] as const).map(isChosenByTurnover)).toEqual([
    false,
    true,
    false,
  ]);
});

it('says why nothing shows a USD-M coin, without asking to record it', () => {
  const markets = [market(0, 'Binance', 'usdm', 'BTC'), market(1, 'Binance', 'spot', 'ETH')];
  expect(absenceOfCoin(markets, { type: 'usdm', base: 'ETH' })).toBe('This coin is not recorded');
  // Recorded, but every exchange that has it is hidden.
  expect(absenceOfCoin(markets, { type: 'usdm', base: 'BTC' })).toBe(
    'BTC is not recorded on the exchanges shown',
  );
  expect(absenceOfCoin(markets, { type: 'usdm', base: '' })).toBe('Choose a coin in the filters');
});

it('marks a column whose prices are converted to the unit of Binance', () => {
  expect(unitNote(1)).toBeNull();
  expect(unitNote(1000)).toEqual({
    text: '×1000',
    hint: 'Prices are converted to the unit of Binance: ×1000',
  });
  expect(unitNote(0.001)?.text).toBe('×0.001');
});
