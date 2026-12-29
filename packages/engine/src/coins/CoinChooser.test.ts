import { DatabaseSync } from 'node:sqlite';
import type { Ticker } from '@tapelog/contracts';
import { HOUR, MINUTE } from '@tapelog/core';
import type { Exchange, ListedTicker, StreamHandlers, TradePoint } from '@tapelog/exchanges';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
// The real readers of the lists: what they make of a missing number is what the chooser gets.
import { toTickers as binanceTickers } from '../../../exchanges/src/binance/tickers.ts';
import { toTickers as bybitTickers } from '../../../exchanges/src/bybit/tickers.ts';
import { toTickers as hyperliquidTickers } from '../../../exchanges/src/hyperliquid/tickers.ts';
import { toTickers as okxTickers } from '../../../exchanges/src/okx/tickers.ts';
import { nextTurn, Recorder } from '../feed/index.ts';
import { openStorage } from '../storage/index.ts';
import { MIGRATIONS } from '../storage/migrations.ts';
import { CLOCK_START, clock, freezeClock } from '../testing/clock.ts';
import { openMemory } from '../testing/openMemory.ts';
import { CoinChooser } from './CoinChooser.ts';

const limits = { inUsd: 100_000_000, outUsd: 50_000_000, outMs: 72 * HOUR };
const M = 1_000_000;

beforeEach(() => {
  freezeClock();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const logged = () => vi.mocked(console.error).mock.calls.map(([text]) => String(text));

/** A ticker of another exchange, or with `isCrypto` one of Binance. */
const ticker = (
  symbol: string,
  base: string,
  { price = 100, volumeUsd = M, ...rest }: Partial<Ticker> = {},
): Ticker => ({
  symbol,
  base,
  contractSize: null,
  tickSize: price / 1000,
  price,
  volumeUsd,
  ...rest,
});
const crypto = (symbol: string, base: string, volumeUsd: number, price = 100) =>
  ticker(symbol, base, { price, volumeUsd, isCrypto: true });

const BINANCE = 'Binance';
const OKX = 'OKX';
const BYBIT = 'Bybit';
const HYPERLIQUID = 'Hyperliquid';
const ALL = [BINANCE, OKX, BYBIT, HYPERLIQUID];
/** So that no list is empty. Binance has no such coin. */
const other = ticker('OTHER', 'OTHER');

/**
 * The real recorder and storage with fake exchanges of the given names. What an exchange lists is changed through
 * `lists`: a list, or a function for one that fails or waits. A new database records BTCUSDT and ETHUSDT of Binance.
 */
function setup(names = ALL, storage = openMemory()) {
  const lists: Record<string, ListedTicker[] | (() => Promise<ListedTicker[]>)> =
    Object.fromEntries(names.map((name) => [name, [other]]));
  const streams = new Map<string, StreamHandlers>();
  /** The stored trade that each stream started after. */
  const afters = new Map<string, TradePoint | undefined>();
  /** Streams opened and closed, in order. */
  const events: string[] = [];
  /** Symbols whose stream cannot be opened. */
  const refusing = new Set<string>();
  const exchangeOf = (name: string): Exchange => ({
    name,
    async listTickers() {
      const list = lists[name]!;
      return typeof list === 'function' ? list() : list;
    },
    openStream({ symbol }, handlers, after) {
      if (refusing.has(symbol)) throw new Error('refused\nby the exchange');
      const stream = `${name} ${symbol}`;
      streams.set(stream, handlers);
      afters.set(stream, after);
      events.push(`open ${stream}`);
      return () => {
        streams.delete(stream);
        events.push(`close ${stream}`);
      };
    },
    async *loadHole() {
      // no trades
    },
  });
  const recorder = new Recorder({ storage, exchanges: names.map(exchangeOf) });
  const chooser = new CoinChooser({ storage, recorder, limits });
  events.length = 0;
  return {
    ...{ lists, streams, afters, events, refusing, storage, recorder, chooser },
    recorded: () => [...streams.keys()].sort(),
    /** A check an hour after the last one. */
    async nextHour() {
      clock.passedMs += HOUR;
      await chooser.run();
    },
  };
}

const failing = (message: string) => async () => {
  throw new Error(message);
};
/** A list that is answered when the test says so. */
function waiting() {
  const { promise, resolve } = Promise.withResolvers<Ticker[]>();
  const asked = Promise.withResolvers<void>();
  const list = () => {
    asked.resolve();
    return promise;
  };
  return { list, resolve, asked: asked.promise };
}

it('records all tickers of a crypto coin that reaches the upper limit on Binance', async () => {
  const { lists, recorded, chooser, storage, recorder } = setup();
  lists[BINANCE] = [
    crypto('SOLUSDT', 'SOL', 70 * M),
    crypto('SOLUSDC', 'SOL', 40 * M),
    crypto('LOWUSDT', 'LOW', 99 * M),
    ticker('TSLAUSDT', 'TSLA', { volumeUsd: 500 * M, isCrypto: false }),
  ];
  lists[OKX] = [ticker('SOL-USDT-SWAP', 'SOL', { volumeUsd: 1 }), ticker('LOW-USDT-SWAP', 'LOW')];
  lists[BYBIT] = [ticker('SOLUSDT', 'SOL'), ticker('SOLPERP', 'SOL'), ticker('TSLAUSDT', 'TSLA')];
  lists[HYPERLIQUID] = [ticker('SOL', 'SOL'), other];
  await chooser.run();
  // BTCUSDT and ETHUSDT, which a new database records, are not chosen.
  expect(recorded()).toEqual([
    'Binance SOLUSDC',
    'Binance SOLUSDT',
    'Bybit SOLPERP',
    'Bybit SOLUSDT',
    'Hyperliquid SOL',
    'OKX SOL-USDT-SWAP',
  ]);
  expect(recorder.markets().every(({ scale, base }) => scale === 1 && base === 'SOL')).toBe(true);
  expect(storage.coins.list()).toEqual([{ base: 'SOL', belowMs: null, checkedTs: CLOCK_START }]);
  expect(chooser.view()).toEqual({
    coins: [{ base: 'SOL', volumeUsd: 110 * M }],
    checkedTs: CLOCK_START,
    errors: [],
  });
});

it('does not take a stock of Binance for the chosen coin of the same name', async () => {
  const { lists, recorded, chooser } = setup([BINANCE]);
  lists[BINANCE] = [
    crypto('ONUSDT', 'ON', 100 * M),
    ticker('ONUSD1', 'ON', { volumeUsd: 900 * M, isCrypto: false }),
  ];
  await chooser.run();
  expect(recorded()).toEqual(['Binance ONUSDT']);
});

it('compares prices with the coin of Binance, not with a stock of its name that turns over more', async () => {
  const { lists, recorded, chooser } = setup([BINANCE, OKX, BYBIT]);
  lists[BINANCE] = [
    crypto('ONUSDT', 'ON', 110 * M, 0.1),
    ticker('ONUSD1', 'ON', { price: 100, volumeUsd: 500 * M, isCrypto: false }),
  ];
  lists[BYBIT] = [ticker('ONUSDT', 'ON', { price: 0.1 })];
  lists[OKX] = [ticker('ON-USDT-SWAP', 'ON', { price: 100 })];
  await chooser.run();
  expect(recorded()).toEqual(['Binance ONUSDT', 'Bybit ONUSDT']);
});

it('takes no price of a stock for that of a coin of its name whose price Binance does not give', async () => {
  const { lists, recorded, chooser } = setup([BINANCE, OKX]);
  lists[BINANCE] = [
    { ...crypto('ONUSDT', 'ON', 110 * M), price: null },
    ticker('ONUSD1', 'ON', { price: 100, volumeUsd: 500 * M, isCrypto: false }),
  ];
  lists[OKX] = [ticker('ON-USDT-SWAP', 'ON', { price: 100 })];
  await chooser.run();
  expect(recorded()).toEqual([]);
  expect(logged()).toContainEqual(expect.stringMatching(/^OKX ON-USDT-SWAP is not .* unknown$/));
});

it('records a ticker in another unit of the coin in that of Binance', async () => {
  const { lists, chooser, recorder } = setup();
  lists[BINANCE] = [crypto('1000PEPEUSDT', '1000PEPE', 100 * M, 0.004)];
  lists[OKX] = [ticker('PEPE-USDT-SWAP', 'PEPE', { price: 0.000004 })];
  await chooser.run();
  expect(recorder.markets()).toMatchObject([
    { symbol: '1000PEPEUSDT', base: '1000PEPE', scale: 1 },
    { symbol: 'PEPE-USDT-SWAP', base: '1000PEPE', scale: 1000 },
  ]);
});

it('compares the price of a new ticker with that of the most traded one on Binance', async () => {
  const { lists, recorded, chooser, nextHour } = setup([BINANCE, OKX]);
  // The less traded ticker comes first, and its price is another one.
  lists[BINANCE] = [crypto('ONUSDC', 'ON', M, 102), crypto('ONUSDT', 'ON', 100 * M, 0.1)];
  const on = (price: number) => [ticker('ON-USDT-SWAP', 'ON', { price })];
  lists[OKX] = on(102);
  await chooser.run();
  await nextHour();
  expect(recorded()).toEqual(['Binance ONUSDC', 'Binance ONUSDT']);
  expect(logged()).toEqual([expect.stringMatching(/^OKX ON-USDT-SWAP .*102.*0\.1/)]);
  expect(chooser.view().errors).toEqual([]);

  lists[OKX] = on(0.14);
  await nextHour();
  expect(recorded()).toContain('OKX ON-USDT-SWAP');
  // Recorded, it is not stopped by its price.
  lists[OKX] = on(102);
  await nextHour();
  expect(recorded()).toContain('OKX ON-USDT-SWAP');
  expect(logged()).toHaveLength(1);
});

const ON = 'ON-USDT-SWAP';
const onOkx = (price: number) => ticker(ON, 'ON', { price });

/**
 * A database of the version before the choice by turnover, with tickers chosen by hand: ON on OKX, which is not the coin
 * of Binance, BTC on OKX with stored trades up to `x9`, and SHIB1000USDT on Bybit under its name of then.
 */
function beforeUpgrade() {
  const db = new DatabaseSync(':memory:');
  for (const migration of MIGRATIONS.slice(0, 6)) db.exec(migration);
  db.exec(`INSERT INTO markets (id, exchange, type, symbol, base, tickSize, baseStep) VALUES
      (5, 'OKX', 'usdm', 'ON-USDT-SWAP', 'ON', 0.1, 0.1), (6, 'OKX', 'usdm', 'BTC-USDT-SWAP', 'BTC', 0.1, 0.1),
      (7, 'Bybit', 'usdm', 'SHIB1000USDT', 'SHIB1000', 0.1, 0.1);
    INSERT INTO segments (id, market, firstId, lastId, fromTs, toTs) VALUES (3, 6, 'x1', 'x9', 1000, 2000);
    PRAGMA user_version = 6`);
  return db;
}

it('starts tickers chosen by hand again after the upgrade, but not a namesake, also when a list fails first', async () => {
  const storage = openStorage(beforeUpgrade());
  const listed = {
    [BINANCE]: [
      crypto('BTCUSDT', 'BTC', 200 * M),
      crypto('ONUSDT', 'ON', 100 * M, 0.1),
      crypto('1000SHIBUSDT', '1000SHIB', 100 * M),
    ],
    [OKX]: [onOkx(102), ticker('BTC-USDT-SWAP', 'BTC')],
    [BYBIT]: [ticker('SHIB1000USDT', '1000SHIB')],
  };
  const first = setup([BINANCE, OKX, BYBIT], storage);
  expect(first.recorded()).toEqual(['Binance BTCUSDT', 'Binance ETHUSDT']);
  Object.assign(first.lists, listed, { [OKX]: failing('OKX 503') });
  await first.chooser.run();
  const onBinance = ['Binance 1000SHIBUSDT', 'Binance BTCUSDT', 'Binance ONUSDT'];
  expect(first.recorded()).toEqual([...onBinance, 'Bybit SHIB1000USDT']);
  first.chooser.close();
  first.recorder.close();

  // The coins are stored as chosen by now, while nothing of OKX was compared.
  const second = setup([BINANCE, OKX, BYBIT], storage);
  Object.assign(second.lists, listed);
  await second.chooser.run();
  await second.nextHour();
  expect(second.recorded()).toEqual([...onBinance, 'Bybit SHIB1000USDT', 'OKX BTC-USDT-SWAP']);
  expect(second.events).toEqual(['open OKX BTC-USDT-SWAP']);
  expect(second.afters.get('OKX BTC-USDT-SWAP')).toEqual({ id: 'x9', ts: 2000 });
  const others = second.recorder.markets().filter(({ exchange }) => exchange !== 'Binance');
  expect(others.map(({ id, base }) => [id, base])).toEqual([
    [6, 'BTC'],
    [7, '1000SHIB'],
  ]);
  expect(logged().slice(1)).toEqual([
    expect.stringMatching(/^OKX ON-USDT-SWAP .*102.*0\.1/), // once
  ]);
});

it('does not stop a ticker of a coin chosen before by its price, also after a restart', async () => {
  const storage = openMemory();
  const first = setup([BINANCE, OKX], storage);
  const listed = [crypto('ONUSDT', 'ON', 100 * M, 0.1)];
  first.lists[BINANCE] = listed;
  first.lists[OKX] = [onOkx(0.1)];
  await first.chooser.run();
  first.lists[OKX] = [onOkx(102)];
  await first.nextHour();
  expect(first.recorded()).toEqual(['Binance ONUSDT', `OKX ${ON}`]);
  first.chooser.close();
  first.recorder.close();

  const second = setup([BINANCE, OKX], storage);
  second.lists[BINANCE] = listed;
  second.lists[OKX] = [onOkx(102)];
  await second.nextHour();
  expect(second.recorded()).toEqual(['Binance ONUSDT', `OKX ${ON}`]);
  expect(second.events).toEqual([]);
  expect(logged()).toEqual([]);
});

it('starts no ticker of a coin whose price Binance no longer gives, and keeps the recorded ones', async () => {
  const { lists, recorded, chooser, nextHour } = setup([BINANCE, OKX]);
  lists[BINANCE] = [crypto('SOLUSDT', 'SOL', 100 * M), crypto('BTCUSDT', 'BTC', 200 * M)];
  lists[OKX] = [ticker('SOL-USDT-SWAP', 'SOL')];
  await chooser.run();
  lists[BINANCE] = [crypto('BTCUSDT', 'BTC', 200 * M)];
  lists[OKX] = [ticker('SOL-USDT-SWAP', 'SOL'), ticker('SOL-USDC-SWAP', 'SOL')];
  await nextHour();
  expect(recorded()).toEqual(['Binance BTCUSDT', 'OKX SOL-USDT-SWAP']);
  expect(chooser.view().coins).toEqual([
    { base: 'BTC', volumeUsd: 200 * M },
    { base: 'SOL', volumeUsd: 0 },
  ]);
});

it('stops recorded tickers of other coins, but not those of an exchange that is not connected', async () => {
  const storage = openMemory();
  const connected = [...ALL, 'Gate'];
  const before = setup(connected, storage);
  const btc = ticker('BTC', 'BTC');
  before.recorder.start('OKX', btc);
  before.recorder.start('Gate', btc);
  before.recorder.close();

  const { lists, chooser, recorder } = setup(ALL, storage);
  const names = () => recorder.markets().map(({ exchange, symbol }) => `${exchange} ${symbol}`);
  lists[BINANCE] = failing('no connection');
  await chooser.run();
  expect(names()).toHaveLength(4); // not before a check succeeds
  lists[BINANCE] = [crypto('ETHUSDT', 'ETH', 100 * M)];
  clock.passedMs += 5 * MINUTE;
  await chooser.run();
  expect(names()).toEqual(['Binance ETHUSDT', 'Gate BTC']);
});

it('stops a coin on all exchanges after 72 h below the lower limit, also over a restart', async () => {
  const storage = openMemory();
  const btc = crypto('BTCUSDT', 'BTC', 200 * M);
  const okxSol = [ticker('SOL-USDT-SWAP', 'SOL')];
  const first = setup([BINANCE, OKX], storage);
  first.lists[BINANCE] = [btc, crypto('SOLUSDT', 'SOL', 100 * M)];
  first.lists[OKX] = okxSol;
  await first.chooser.run();
  first.streams
    .get('OKX SOL-USDT-SWAP')!
    .onTrade({ id: 1, ts: CLOCK_START, price: 100, qty: 1, side: 1 }, false);
  first.recorder.flush();
  const { id } = first.recorder.markets().find(({ symbol }) => symbol === 'SOL-USDT-SWAP')!;

  const low = [btc, crypto('SOLUSDT', 'SOL', 49 * M)];
  first.lists[BINANCE] = low;
  // The first check below the limit has counted nothing, the 40th 39 h.
  for (let check = 1; check <= 40; check++) await first.nextHour();
  expect(storage.coins.list()).toMatchObject([
    { base: 'BTC', belowMs: null },
    { base: 'SOL', belowMs: 39 * HOUR },
  ]);
  first.chooser.close();
  first.recorder.close();

  const second = setup([BINANCE, OKX], storage);
  second.lists[BINANCE] = low;
  second.lists[OKX] = okxSol;
  for (let check = 41; check <= 72; check++) await second.nextHour();
  expect(second.recorded()).toEqual(['Binance BTCUSDT', 'Binance SOLUSDT', 'OKX SOL-USDT-SWAP']);
  await second.nextHour();
  expect(second.recorded()).toEqual(['Binance BTCUSDT']);
  expect(storage.coins.list().map(({ base }) => base)).toEqual(['BTC']);
  expect(storage.segments.list(id)).toMatchObject([{ firstId: 1, lastId: 1 }]);
});

it.each([
  ['fails', failing('no\n connection'), 'Binance: no connection'],
  ['is empty', [], 'Binance: the list of tickers is empty'],
  ['has no crypto', [other], 'Binance: the list of tickers has no crypto'],
])('changes nothing anywhere while the list of Binance %s', async (_, broken, error) => {
  const { lists, events, storage, chooser, nextHour } = setup([BINANCE, OKX]);
  const sol = crypto('SOLUSDT', 'SOL', 100 * M);
  lists[BINANCE] = [sol];
  lists[OKX] = [ticker('SOL-USDT-SWAP', 'SOL')];
  await chooser.run();
  const stored = storage.coins.list();
  const { coins, checkedTs } = chooser.view();
  events.length = 0;

  lists[BINANCE] = broken;
  lists[OKX] = [ticker('SOL-USDC-SWAP', 'SOL')];
  await nextHour();
  expect(events).toEqual([]);
  expect(storage.coins.list()).toEqual(stored);
  expect(chooser.view()).toEqual({ coins, checkedTs, errors: [error] });
  expect(logged()).toEqual([error]);

  lists[BINANCE] = [sol];
  clock.passedMs += 5 * MINUTE - 1;
  await chooser.run();
  expect(chooser.view().errors).toEqual([error]);
  clock.passedMs += 1;
  await chooser.run();
  expect(chooser.view().errors).toEqual([]);
  expect(events).toEqual(['close OKX SOL-USDT-SWAP', 'open OKX SOL-USDC-SWAP']);
});

it('checks again an hour after a check that succeeded, not before', async () => {
  const { lists, chooser, storage } = setup([BINANCE]);
  const checkedTs = () => storage.coins.list()[0]!.checkedTs - CLOCK_START;
  lists[BINANCE] = [crypto('BTCUSDT', 'BTC', 200 * M)];
  await chooser.run();
  clock.passedMs = HOUR - 1;
  await chooser.run();
  expect(checkedTs()).toBe(0);
  clock.passedMs = HOUR;
  await chooser.run();
  expect(checkedTs()).toBe(HOUR);
  // A clock set back does not stop the checks until it has caught up.
  clock.passedMs = -HOUR;
  await chooser.run();
  expect(checkedTs()).toBe(-HOUR);
});

it('leaves an exchange as it is while its list fails, and brings the others up to date', async () => {
  const { lists, recorded, chooser, nextHour } = setup();
  const btc = crypto('BTCUSDT', 'BTC', 200 * M);
  lists[BINANCE] = [btc, crypto('SOLUSDT', 'SOL', 100 * M)];
  lists[OKX] = [ticker('SOL-USDT-SWAP', 'SOL')];
  lists[BYBIT] = [ticker('SOLUSDT', 'SOL')];
  await chooser.run();
  lists[BINANCE] = [btc];
  for (let check = 1; check <= 72; check++) await nextHour();

  // SOL leaves with this check, and BTC is new on Hyperliquid.
  lists[OKX] = failing('OKX 503');
  lists[HYPERLIQUID] = [ticker('BTC', 'BTC')];
  await nextHour();
  expect(recorded()).toEqual(['Binance BTCUSDT', 'Hyperliquid BTC', 'OKX SOL-USDT-SWAP']);
  expect(chooser.view().errors).toEqual(['OKX: OKX 503']);

  lists[OKX] = [];
  clock.passedMs += 5 * MINUTE;
  await chooser.run();
  expect(recorded()).toContain('OKX SOL-USDT-SWAP');
  expect(chooser.view().errors).toEqual(['OKX: the list of tickers is empty']);

  lists[OKX] = [ticker('BTC-USDT-SWAP', 'BTC'), ticker('SOL-USDT-SWAP', 'SOL')];
  clock.passedMs += 5 * MINUTE;
  await chooser.run();
  expect(recorded()).toEqual(['Binance BTCUSDT', 'Hyperliquid BTC', 'OKX BTC-USDT-SWAP']);
  expect(chooser.view().errors).toEqual([]);
});

it('shows the error of a check until another one has succeeded, not only begun', async () => {
  const { lists, chooser } = setup([BINANCE]);
  lists[BINANCE] = failing('timeout');
  await chooser.run();
  const { list, resolve, asked } = waiting();
  lists[BINANCE] = list;
  clock.passedMs += 5 * MINUTE;
  const check = chooser.run();
  await asked;
  expect(chooser.view().errors).toEqual(['Binance: timeout']);
  resolve([crypto('BTCUSDT', 'BTC', 100 * M)]);
  await check;
  expect(chooser.view().errors).toEqual([]);
});

it.each([
  [
    'its message',
    new Error('getaddrinfo ENOTFOUND fapi.binance.com'),
    'Binance: fetch failed: getaddrinfo ENOTFOUND fapi.binance.com',
  ],
  // As when every address of a host refuses.
  [
    'its code when it has no message',
    Object.assign(new AggregateError([]), { code: 'ECONNREFUSED' }),
    'Binance: fetch failed: ECONNREFUSED',
  ],
  ['nothing when it has neither', new Error(''), 'Binance: fetch failed'],
])('names the cause of a network error by %s', async (_, cause, text) => {
  const { lists, chooser } = setup([BINANCE]);
  lists[BINANCE] = async () => {
    throw new Error('fetch failed', { cause });
  };
  await chooser.run();
  expect(chooser.view().errors).toEqual([text]);
});

it('stops a ticker that is no longer listed, and goes on with it when it is back', async () => {
  const { lists, recorded, chooser, nextHour, recorder } = setup([BINANCE, OKX]);
  lists[BINANCE] = [crypto('BTCUSDT', 'BTC', 200 * M)];
  const swap = ticker('BTC-USDT-SWAP', 'BTC');
  lists[OKX] = [swap, other];
  await chooser.run();
  const markets = recorder.markets();
  lists[OKX] = [other];
  await nextHour();
  expect(recorded()).toEqual(['Binance BTCUSDT']);
  lists[OKX] = [swap, other];
  await nextHour();
  expect(recorder.markets()).toEqual(markets);
  expect(recorded()).toEqual(['Binance BTCUSDT', 'OKX BTC-USDT-SWAP']);
});

it.each([BINANCE, OKX])(
  'changes nothing after a close while the list of %s is awaited',
  async (key) => {
    const { lists, events, storage, recorder, chooser } = setup([BINANCE, OKX]);
    const listed: Record<string, Ticker[]> = {
      [BINANCE]: [crypto('SOLUSDT', 'SOL', 100 * M)],
      [OKX]: [ticker('SOL-USDT-SWAP', 'SOL')],
    };
    Object.assign(lists, listed);
    const { list, resolve, asked } = waiting();
    lists[key] = list;
    const check = chooser.run();
    await asked;
    const stored = storage.coins.list();
    chooser.close();
    const replace = vi.spyOn(storage.coins, 'replace');
    const stop = vi.spyOn(storage.markets, 'stop');
    // The storage may be closed by now, so nothing is read either.
    const reads = [vi.spyOn(storage.coins, 'list'), vi.spyOn(storage.markets, 'list')];
    const ask = vi.spyOn(recorder, 'listed');
    resolve(listed[key]!);
    await check;
    clock.passedMs += HOUR;
    await chooser.run();
    for (const read of reads) expect(read).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
    expect(events).toEqual([]);
    expect(storage.coins.list()).toEqual(stored);
    expect(replace).not.toHaveBeenCalled();
    expect(stop).not.toHaveBeenCalled();
  },
);

it('lets live trades in between two starts, and starts nothing after a close there', async () => {
  const { lists, events, refusing, chooser } = setup([BINANCE]);
  refusing.add('BADUSDT');
  lists[BINANCE] = ['BTC', 'BAD', 'ETH', 'SOL', 'XRP'].map((base) =>
    crypto(`${base}USDT`, base, 200 * M),
  );
  // BTCUSDT and ETHUSDT are recorded already, SOLUSDT starts first.
  const push = events.push.bind(events);
  vi.spyOn(events, 'push').mockImplementation((event) => {
    void nextTurn().then(() => {
      push('live trade');
      chooser.close();
    });
    return push(event);
  });
  await chooser.run();
  await nextTurn();
  expect(events).toEqual(['open Binance SOLUSDT', 'live trade']);
});

it('does one check at a time', async () => {
  const { lists, events, chooser } = setup([BINANCE]);
  const { list, resolve, asked } = waiting();
  const calls = vi.fn(list);
  lists[BINANCE] = calls;
  const check = chooser.run();
  await asked;
  clock.passedMs += 2 * HOUR;
  await chooser.run();
  expect(calls).toHaveBeenCalledTimes(1);
  resolve([crypto('BTCUSDT', 'BTC', 100 * M), crypto('SOLUSDT', 'SOL', 100 * M)]);
  await check;
  expect(events).toEqual(['close Binance ETHUSDT', 'open Binance SOLUSDT']);
});

it('names a ticker that cannot start, starts the others, and tries it again after 5 min', async () => {
  const { lists, recorded, refusing, chooser } = setup([BINANCE, OKX]);
  lists[BINANCE] = [crypto('1000PEPEUSDT', '1000PEPE', 100 * M)];
  lists[OKX] = [
    ticker('PEPE-USDT-SWAP', 'PEPE', { price: 0.1 }),
    ticker('PEPE-USDC-SWAP', 'PEPE', { price: 0.1 }),
  ];
  refusing.add('PEPE-USDT-SWAP');
  await chooser.run();
  expect(recorded()).toEqual(['Binance 1000PEPEUSDT', 'OKX PEPE-USDC-SWAP']);
  const error = 'OKX PEPE-USDT-SWAP ×1000: refused by the exchange';
  expect(chooser.view().errors).toEqual([error]);
  expect(logged()).toEqual([error]);
  refusing.clear();
  clock.passedMs += 5 * MINUTE;
  await chooser.run();
  expect(recorded()).toContain('OKX PEPE-USDT-SWAP');
  expect(chooser.view().errors).toEqual([]);
});

it('stops a ticker recorded in its own unit before it starts in that of Binance', async () => {
  const { lists, events, chooser, recorder, storage } = setup([BINANCE, HYPERLIQUID]);
  const pepe = ticker('kPEPE', 'PEPE', { price: 0.1 });
  const old = recorder.start('Hyperliquid', pepe);
  events.length = 0;
  lists[BINANCE] = [crypto('BTCUSDT', 'BTC', 200 * M), crypto('1000PEPEUSDT', '1000PEPE', 100 * M)];
  lists[HYPERLIQUID] = [pepe];
  await chooser.run();
  expect(events.filter((event) => event.includes('kPEPE'))).toEqual([
    'close Hyperliquid kPEPE',
    'open Hyperliquid kPEPE',
  ]);
  const now = recorder.markets().find(({ symbol }) => symbol === 'kPEPE')!;
  expect(now).toMatchObject({ base: '1000PEPE', scale: 1000 });
  expect(now.id).not.toBe(old.id);
  expect(storage.markets.nameOf(old.id)).toBe('Hyperliquid kPEPE');
  expect(storage.markets.nameOf(now.id)).toBe('Hyperliquid kPEPE ×1000');
});

it('stores a ticker apart when its exchange begins to count it in another unit', async () => {
  // Rule: prices of two units never mix in one market.
  const { lists, chooser, recorder, nextHour } = setup([BINANCE, OKX]);
  lists[BINANCE] = [crypto('1000PEPEUSDT', '1000PEPE', 100 * M)];
  const swap = 'PEPE-USDT-SWAP';
  lists[OKX] = [ticker(swap, 'PEPE', { price: 0.1 })];
  await chooser.run();
  const onOkxNow = () => recorder.markets().filter(({ symbol }) => symbol === swap);
  const [old] = onOkxNow();
  expect(old).toMatchObject({ base: '1000PEPE', scale: 1000 });
  lists[OKX] = [ticker(swap, '1000PEPE')];
  await nextHour();
  expect(onOkxNow()).toMatchObject([{ base: '1000PEPE', scale: 1 }]);
  expect(onOkxNow()[0]!.id).not.toBe(old!.id);
});

it('gives a recorded ticker the name of its coin without a new stream', async () => {
  const { lists, events, chooser, recorder } = setup([BINANCE, BYBIT]);
  const old = recorder.start('Bybit', ticker('SHIB1000USDT', 'SHIB1000'));
  events.length = 0;
  lists[BINANCE] = [crypto('1000SHIBUSDT', '1000SHIB', 100 * M)];
  // Twice the price of Binance: one that is recorded is not judged by it.
  lists[BYBIT] = [ticker('SHIB1000USDT', '1000SHIB', { price: 200, tickSize: 0.1 })];
  await chooser.run();
  expect(recorder.markets()[0]).toEqual({ ...old, base: '1000SHIB' });
  expect(events.filter((event) => event.includes('Bybit'))).toEqual([]);
});

it('gives a ticker to the more traded of two units of one coin, and those of Binance to their own', async () => {
  const { lists, chooser, recorder } = setup([BINANCE, OKX]);
  lists[BINANCE] = [
    crypto('PEPEUSDT', 'PEPE', 200 * M, 0.1),
    crypto('1000PEPEUSDT', '1000PEPE', 100 * M, 100),
  ];
  lists[OKX] = [
    ticker('PEPE-USDT-SWAP', 'PEPE', { price: 0.1 }),
    ticker('PEPE1000-USDT-SWAP', '1000PEPE', { price: 100 }),
  ];
  await chooser.run();
  const scales = Object.fromEntries(
    recorder.markets().map(({ symbol, base, scale }) => [symbol, [base, scale]]),
  );
  expect(scales).toEqual({
    PEPEUSDT: ['PEPE', 1],
    '1000PEPEUSDT': ['1000PEPE', 1],
    'PEPE-USDT-SWAP': ['PEPE', 1],
    'PEPE1000-USDT-SWAP': ['PEPE', 0.001],
  });
});

it('shows the stored coins without a turnover before the first check after a start', async () => {
  const { chooser, storage, recorder, lists } = setup([BINANCE]);
  expect(chooser.view()).toEqual({ coins: [], checkedTs: null, errors: [] });
  lists[BINANCE] = [crypto('AUSDT', 'A', 100 * M), crypto('BUSDT', 'B', 300 * M)];
  await chooser.run();
  expect(chooser.view().coins).toEqual([
    { base: 'B', volumeUsd: 300 * M },
    { base: 'A', volumeUsd: 100 * M },
  ]);
  const restarted = new CoinChooser({ storage, recorder, limits });
  expect(restarted.view()).toEqual({
    coins: [
      { base: 'A', volumeUsd: null },
      { base: 'B', volumeUsd: null },
    ],
    // No check of this service has been complete yet, whatever the stored coins tell.
    checkedTs: null,
    errors: [],
  });
});

it('tells the time of the last check in which nothing failed, since the start of the service', async () => {
  const { lists, chooser, storage, recorder } = setup([BINANCE, OKX]);
  lists[BINANCE] = [crypto('BTCUSDT', 'BTC', 200 * M)];
  await chooser.run();
  expect(chooser.view().checkedTs).toBe(CLOCK_START);
  lists[OKX] = failing('timeout');
  for (const passedMs of [HOUR, HOUR + 5 * MINUTE, 2 * HOUR]) {
    clock.passedMs = passedMs;
    await chooser.run();
    expect(chooser.view()).toMatchObject({ checkedTs: CLOCK_START, errors: ['OKX: timeout'] });
  }
  // The coins themselves were checked: their count goes on from the last check.
  expect(storage.coins.list()[0]!.checkedTs).toBe(CLOCK_START + 2 * HOUR);

  const restarted = new CoinChooser({ storage, recorder, limits });
  await restarted.run();
  expect(restarted.view()).toMatchObject({ checkedTs: null, errors: ['OKX: timeout'] });
  lists[OKX] = [other];
  clock.passedMs += 5 * MINUTE;
  await restarted.run();
  expect(restarted.view()).toMatchObject({ checkedTs: Date.now(), errors: [] });
});

it('changes nothing and tries again when the coins cannot be stored', async () => {
  const { lists, events, chooser, storage } = setup([BINANCE]);
  lists[BINANCE] = [crypto('SOLUSDT', 'SOL', 100 * M)];
  vi.spyOn(storage.coins, 'replace').mockImplementationOnce(() => {
    throw new Error('disk full');
  });
  await chooser.run();
  expect(events).toEqual([]);
  expect(chooser.view()).toEqual({
    coins: [],
    checkedTs: null,
    errors: ['Cannot check the coins of Binance: disk full'],
  });
  clock.passedMs += 5 * MINUTE;
  await chooser.run();
  expect(chooser.view().errors).toEqual([]);
  expect(events).toContain('open Binance SOLUSDT');
});

/** What the exchange tells of SOL in one answer: undefined is no row at all. */
interface Told {
  price: string;
  turnover: string;
}
const perpetual = { contractType: 'PERPETUAL', status: 'TRADING', underlyingType: 'COIN' };
const REAL: Record<string, (told: Partial<Told> | undefined) => ListedTicker[]> = {
  [BINANCE]: (told) =>
    binanceTickers(
      ['BTC', 'SOL'].map((base) => ({
        ...perpetual,
        ...{ symbol: `${base}USDT`, baseAsset: base, quoteAsset: 'USDT' },
        filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.1' }],
      })),
      [
        { symbol: 'BTCUSDT', lastPrice: '100', quoteVolume: '200000000' },
        ...(told
          ? [
              {
                ...{ symbol: 'SOLUSDT', lastPrice: told.price! },
                quoteVolume: told.turnover!,
              },
            ]
          : []),
      ],
    ),
  [OKX]: (told) =>
    okxTickers(
      ['BTC', 'SOL'].map((base) => ({
        ...{ instId: `${base}-USDT-SWAP`, state: 'live', settleCcy: 'USDT', ctType: 'linear' },
        ...{ ctVal: '1', ctValCcy: base, tickSz: '0.1' },
      })),
      [
        { instId: 'BTC-USDT-SWAP', last: '100', volCcy24h: '1' },
        ...(told
          ? [{ instId: 'SOL-USDT-SWAP', last: told.price!, volCcy24h: told.turnover! }]
          : []),
      ],
    ),
  [BYBIT]: (told) =>
    bybitTickers(
      ['BTC', 'SOL'].map((base) => ({
        ...{ symbol: `${base}USDT`, contractType: 'LinearPerpetual', status: 'Trading' },
        ...{ baseCoin: base, quoteCoin: 'USDT', priceFilter: { tickSize: '0.1' } },
      })),
      [
        { symbol: 'BTCUSDT', lastPrice: '100', turnover24h: '1' },
        ...(told
          ? [{ symbol: 'SOLUSDT', lastPrice: told.price!, turnover24h: told.turnover! }]
          : []),
      ],
    ),
  [HYPERLIQUID]: (told) =>
    hyperliquidTickers([
      { universe: ['BTC', 'SOL'].map((name) => ({ name, szDecimals: 2 })) },
      [
        { markPx: '100', dayNtlVlm: '1' },
        ...(told ? [{ markPx: told.price ?? null, dayNtlVlm: told.turnover! }] : []),
      ],
    ]),
};
const SYMBOLS: Record<string, string> = {
  [BINANCE]: 'SOLUSDT',
  [OKX]: 'SOL-USDT-SWAP',
  [BYBIT]: 'SOLUSDT',
  [HYPERLIQUID]: 'SOL',
};
const GOOD: Told = { price: '100', turnover: '100000000' };

it.each(
  ALL.flatMap((key) => [
    { key, answer: 'no row', told: undefined },
    { key, answer: 'an empty price', told: { ...GOOD, price: '' } },
    { key, answer: 'no price', told: { turnover: GOOD.turnover } },
    { key, answer: 'a price of 0', told: { ...GOOD, price: '0' } },
  ]),
)('goes on with a ticker of which $key gives $answer', async ({ key, told }) => {
  const { lists, recorded, events, storage, chooser, nextHour } = setup();
  for (const name of ALL) lists[name] = REAL[name]!(GOOD);
  await chooser.run();
  const all = recorded();
  expect(all).toHaveLength(8); // BTC and SOL on each
  events.length = 0;

  lists[key] = REAL[key]!(told);
  await nextHour();
  expect(events).toEqual([]);
  expect(storage.coins.list().map(({ base, belowMs }) => [base, belowMs])).toEqual([
    ['BTC', null],
    ['SOL', null],
  ]);
  const error = `${key.replace(':', ' ')} ${SYMBOLS[key]}: listed without a price`;
  expect(chooser.view().errors).toEqual([error]);
  expect(logged()).toEqual([error]);

  lists[key] = REAL[key]!(GOOD);
  clock.passedMs += 5 * MINUTE;
  await chooser.run();
  expect(chooser.view().errors).toEqual([]);

  // Really gone from the list, it stops.
  lists[key] = REAL[key]!(GOOD).filter(({ symbol }) => symbol !== SYMBOLS[key]);
  await nextHour();
  expect(recorded()).toHaveLength(7);
  expect(chooser.view().errors).toEqual([]);
});

it.each([
  { answer: 'no row', told: undefined, error: 'price' },
  { answer: 'an empty turnover', told: { ...GOOD, turnover: '' }, error: 'turnover' },
])(
  'keeps the count of a coin of which Binance gives $answer, and shows no turnover',
  async ({ told, error }) => {
    const { lists, storage, chooser, nextHour } = setup([BINANCE]);
    const count = () => storage.coins.list().find(({ base }) => base === 'SOL');
    const listed = REAL[BINANCE]!;
    lists[BINANCE] = listed(GOOD);
    await chooser.run();
    lists[BINANCE] = listed({ ...GOOD, turnover: '49000000' });
    await nextHour();
    await nextHour();
    const before = { base: 'SOL', belowMs: HOUR, checkedTs: CLOCK_START + 2 * HOUR };
    expect(count()).toEqual(before);

    lists[BINANCE] = listed(told);
    await nextHour();
    expect(count()).toEqual(before);
    expect(chooser.view()).toMatchObject({
      coins: [
        { base: 'BTC', volumeUsd: 200 * M },
        { base: 'SOL', volumeUsd: null },
      ],
      errors: [`Binance SOLUSDT: listed without a ${error}`],
    });
  },
);

it('starts nothing elsewhere of a coin whose price Binance does not give, until it does', async () => {
  const { lists, recorded, chooser } = setup([BINANCE, OKX]);
  const btc = crypto('BTCUSDT', 'BTC', 200 * M);
  const sol = crypto('SOLUSDT', 'SOL', 100 * M);
  lists[BINANCE] = [btc, { ...sol, price: null }];
  lists[OKX] = [ticker('SOL-USDT-SWAP', 'SOL')];
  await chooser.run();
  // Chosen by its known turnover, but it cannot start either.
  expect(chooser.view().coins).toContainEqual({ base: 'SOL', volumeUsd: 100 * M });
  expect(recorded()).toEqual(['Binance BTCUSDT']);
  lists[BINANCE] = [btc, sol];
  clock.passedMs += 5 * MINUTE;
  await chooser.run();
  expect(recorded()).toEqual(['Binance BTCUSDT', 'Binance SOLUSDT', 'OKX SOL-USDT-SWAP']);
});

it('does not start a ticker without a price, and starts it once it has one', async () => {
  const { lists, recorded, chooser } = setup([BINANCE, OKX]);
  lists[BINANCE] = [crypto('SOLUSDT', 'SOL', 100 * M)];
  const swap = ticker('SOL-USDT-SWAP', 'SOL');
  lists[OKX] = [{ ...swap, price: null }, other];
  await chooser.run();
  expect(recorded()).toEqual(['Binance SOLUSDT']);
  expect(chooser.view().errors).toEqual(['OKX SOL-USDT-SWAP: listed without a price']);
  // The turnover counts only on Binance.
  lists[OKX] = [{ ...swap, volumeUsd: null }, other];
  clock.passedMs += 5 * MINUTE;
  await chooser.run();
  expect(recorded()).toEqual(['Binance SOLUSDT', 'OKX SOL-USDT-SWAP']);
  expect(chooser.view().errors).toEqual([]);
});

it('neither starts a ticker without a tick size nor stops a recorded one, and names it', async () => {
  // Design: a missing tick size is an error of the check as a missing price is.
  const { lists, recorded, events, chooser, nextHour } = setup([BINANCE, OKX]);
  const sol = crypto('SOLUSDT', 'SOL', 100 * M);
  const swap = ticker('SOL-USDT-SWAP', 'SOL');
  lists[BINANCE] = [{ ...sol, tickSize: null }];
  lists[OKX] = [{ ...swap, tickSize: null }];
  const errors = [
    'Binance SOLUSDT: listed without a tick size',
    'OKX SOL-USDT-SWAP: listed without a tick size',
  ];
  await chooser.run();
  expect(recorded()).toEqual([]);
  expect(chooser.view().errors).toEqual(errors);
  lists[BINANCE] = [sol];
  lists[OKX] = [swap];
  await nextHour();
  expect(recorded()).toEqual(['Binance SOLUSDT', 'OKX SOL-USDT-SWAP']);
  events.length = 0;
  lists[BINANCE] = [{ ...sol, tickSize: null }];
  lists[OKX] = [{ ...swap, tickSize: null }];
  await nextHour();
  expect(events).toEqual([]);
  expect(chooser.view().errors).toEqual(errors);
});

it('neither starts nor names tickers without a price or turnover of a coin that is not chosen', async () => {
  const { lists, recorded, chooser } = setup([BINANCE, OKX]);
  const unpriced = { price: null, volumeUsd: null };
  lists[BINANCE] = [
    crypto('SOLUSDT', 'SOL', 100 * M),
    { ...crypto('NEWUSDT', 'NEW', 0), ...unpriced },
    // It has a price, so only its unknown turnover keeps it from a start.
    { ...crypto('HALFUSDT', 'HALF', 0), volumeUsd: null },
  ];
  lists[OKX] = [
    other,
    { ...ticker('NEW-USDT-SWAP', 'NEW'), ...unpriced },
    ticker('HALF-USDT-SWAP', 'HALF'),
  ];
  await chooser.run();
  expect(recorded()).toEqual(['Binance SOLUSDT']);
  expect(chooser.view().errors).toEqual([]);
  expect(logged()).toEqual([]);
});

it('goes on with a recorded ticker while it is unknown whether its coin is to be chosen', async () => {
  // As at the first check after the upgrade: BTCUSDT and ETHUSDT are recorded, and no coin is chosen yet.
  const { lists, events, chooser, nextHour } = setup([BINANCE]);
  const eth = crypto('ETHUSDT', 'ETH', 100 * M);
  lists[BINANCE] = [eth, { ...crypto('BTCUSDT', 'BTC', 0), price: null, volumeUsd: null }];
  await chooser.run();
  expect(events).toEqual([]);
  expect(chooser.view().coins.map(({ base }) => base)).toEqual(['ETH']);
  expect(chooser.view().errors).toEqual([]);
  lists[BINANCE] = [eth, crypto('BTCUSDT', 'BTC', 99 * M)];
  await nextHour();
  expect(events).toEqual(['close Binance BTCUSDT']);
});

it('takes a list without any price for a failure of the exchange', async () => {
  const { lists, events, storage, chooser, nextHour } = setup([BINANCE, OKX]);
  lists[BINANCE] = REAL[BINANCE]!(GOOD);
  lists[OKX] = REAL[OKX]!(GOOD);
  await chooser.run();
  events.length = 0;
  const stored = storage.coins.list();
  lists[BINANCE] = REAL[BINANCE]!(GOOD).map((item) => ({ ...item, price: null, volumeUsd: null }));
  lists[OKX] = [];
  await nextHour();
  expect(events).toEqual([]);
  expect(storage.coins.list()).toEqual(stored);
  expect(chooser.view().errors).toEqual(['Binance: the list of tickers has no prices']);
});

it('moves no ticker to another unit of its coin on a turnover or price that is unknown', async () => {
  const { lists, events, chooser, nextHour } = setup([BINANCE, OKX]);
  const pepe = crypto('PEPEUSDT', 'PEPE', 200 * M, 0.1);
  const thousand = crypto('1000PEPEUSDT', '1000PEPE', 100 * M, 100);
  const swap = ticker('PEPE-USDT-SWAP', 'PEPE', { price: 0.1 });
  lists[BINANCE] = [pepe, thousand];
  lists[OKX] = [swap, other];
  await chooser.run();
  events.length = 0;
  // 1000PEPE is now the more traded one as far as is known, but its place is not certain.
  lists[BINANCE] = [{ ...pepe, volumeUsd: null }, thousand];
  await nextHour();
  expect(events).toEqual([]);
  // It is for certain, but the ticker could not start again without its price.
  lists[BINANCE] = [{ ...pepe, volumeUsd: 90 * M }, thousand];
  for (const unknown of [{ price: null }, { tickSize: null }]) {
    lists[OKX] = [{ ...swap, ...unknown }, other];
    await nextHour();
    expect(events).toEqual([]);
  }
  // Nor without that of its new unit on Binance.
  lists[OKX] = [swap, other];
  lists[BINANCE] = [
    { ...pepe, volumeUsd: 90 * M },
    { ...thousand, price: null },
  ];
  await nextHour();
  expect(events).toEqual([]);
  lists[BINANCE] = [{ ...pepe, volumeUsd: 90 * M }, thousand];
  await nextHour();
  expect(events).toEqual(['close OKX PEPE-USDT-SWAP', 'open OKX PEPE-USDT-SWAP']);
});

it('stops a ticker that its exchange counts in another unit from now on, also without a price', async () => {
  // Rule: prices of two units never mix in one market. So this one does not go on.
  const { lists, recorded, chooser, nextHour } = setup([BINANCE, OKX]);
  lists[BINANCE] = [crypto('1000PEPEUSDT', '1000PEPE', 100 * M)];
  const swap = ticker('PEPE-USDT-SWAP', 'PEPE', { price: 0.1 });
  lists[OKX] = [swap, other];
  await chooser.run();
  expect(recorded()).toContain('OKX PEPE-USDT-SWAP');
  lists[OKX] = [{ ...swap, base: '1000PEPE', price: null }, other];
  await nextHour();
  expect(recorded()).toEqual(['Binance 1000PEPEUSDT']);
  expect(chooser.view().errors).toEqual(['OKX PEPE-USDT-SWAP: listed without a price']);
});
