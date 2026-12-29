import { expect, it } from 'vitest';
import type { Market, Ticker, Venue } from '../../api';
import {
  absenceOfCoin,
  checkTexts,
  exchangesOf,
  findRecordedCoins,
  findTickers,
  liveIdsOf,
  noCoinText,
  marketOf,
  recordedOf,
  unitNote,
} from './helpers';

const ticker = (symbol: string, base: string, volumeUsd: number) =>
  ({ symbol, base, volumeUsd, tickSize: 1, price: 1, contractSize: null }) as Ticker;
const market = (id: number, exchange: string, base: string, symbol = `${base}USDT`) =>
  ({ id, exchange, base, symbol }) as Market;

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
  const many = Array.from({ length: 60 }, (_, i) => ticker(`C${i}`, 'C', i));
  expect(findTickers(many, [], 'c')).toHaveLength(50);
});

it('shows the chosen ticker of a coin, else the first recorded one', () => {
  const markets = [
    market(0, 'Binance', 'BTC'),
    market(1, 'Binance', 'BTC', 'BTCUSDC'),
    market(3, 'Bybit', 'BTC'),
  ];
  expect(marketOf(markets, 'Binance', 'BTC', 1)).toBe(markets[1]);
  expect(marketOf(markets, 'Binance', 'BTC', 3)).toBe(markets[0]);
  expect(marketOf(markets, 'Binance', 'BTC', undefined)).toBe(markets[0]);
  expect(marketOf(markets, 'OKX', 'BTC', undefined)).toBeUndefined();
});

it('lists the connected exchanges and then the others with recorded tickers', () => {
  const venues: Venue[] = [
    { exchange: 'Binance', type: 'usdm' },
    { exchange: 'Bybit', type: 'usdm' },
  ];
  const markets = [market(0, 'OKX', 'BTC'), market(1, 'Bybit', 'ETH')];
  expect(exchangesOf(venues, markets)).toEqual(['Binance', 'Bybit', 'OKX']);
  expect(exchangesOf([], [])).toEqual([]);
});

it('lists the recorded tickers of a coin on an exchange', () => {
  const markets = [
    market(0, 'Binance', 'BTC'),
    market(1, 'Binance', 'BTC', 'BTCUSDC'),
    market(3, 'Bybit', 'BTC'),
    market(4, 'Binance', 'ETH'),
  ];
  expect(recordedOf(markets, 'Binance', 'BTC').map(({ id }) => id)).toEqual([0, 1]);
  expect(recordedOf(markets, 'OKX', 'BTC')).toEqual([]);
});

it('offers the recorded coins: from the start of the name first, then by turnover, at most 50', () => {
  const markets = [
    market(0, 'Binance', 'BTC'),
    market(1, 'Binance', 'BTC', 'BTCUSDC'),
    market(2, 'OKX', 'BTC'),
    market(3, 'Binance', 'WBTC'),
    market(6, 'Bybit', 'BTCX'), // the turnover of this one is not known
    market(4, 'Binance', 'BTCDOM'),
    market(5, 'Binance', 'ETH'),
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
  const many = Array.from({ length: 60 }, (_, i) => market(i, 'Binance', `C${i}`));
  expect(findRecordedCoins(many, [], 'c')).toHaveLength(50);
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
  const markets = [market(0, 'Binance', 'BTC')];
  expect(noCoinText(markets, undefined)).toBe('Loading…');
  expect(noCoinText(markets, [])).toBe('No such coin');
  expect(noCoinText([], [])).toBe('Nothing is recorded yet');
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

it('says why nothing shows a coin, without asking to record it', () => {
  const markets = [market(0, 'Binance', 'BTC')];
  expect(absenceOfCoin(markets, 'ETH')).toBe('This coin is not recorded');
  // Recorded, but every exchange that has it is hidden.
  expect(absenceOfCoin(markets, 'BTC')).toBe('BTC is not recorded on the exchanges shown');
  expect(absenceOfCoin(markets, '')).toBe('Choose a coin in the filters');
});

it('marks a column whose prices are converted to the unit of Binance', () => {
  expect(unitNote(1)).toBeNull();
  expect(unitNote(1000)).toEqual({
    text: '×1000',
    hint: 'Prices are converted to the unit of Binance: ×1000',
  });
  expect(unitNote(0.001)?.text).toBe('×0.001');
});
