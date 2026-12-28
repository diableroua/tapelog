import type { MarketType, Ticker } from '@tapelog/contracts';
import { HOUR, MINUTE } from '@tapelog/core';
import type { Exchange, StreamHandlers } from '@tapelog/exchanges';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTurn, Recorder } from '../feed/index.ts';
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

const BINANCE = 'Binance:usdm';
const OKX = 'OKX:usdm';
const BYBIT = 'Bybit:usdm';
const HYPERLIQUID = 'Hyperliquid:usdm';
const ALL = [BINANCE, OKX, BYBIT, HYPERLIQUID];
/** So that no list is empty. Binance has no such coin. */
const other = ticker('OTHER', 'OTHER');

/**
 * The real recorder and storage with fake exchanges, named by `name:type`. What an exchange lists is changed through
 * `lists`: a list, or a function for one that fails or waits. A new database records BTCUSDT and ETHUSDT of Binance.
 */
function setup(venues = ALL, storage = openMemory()) {
  const lists: Record<string, Ticker[] | (() => Promise<Ticker[]>)> = Object.fromEntries(
    venues.map((key) => [key, [other]]),
  );
  const streams = new Map<string, StreamHandlers>();
  /** Streams opened and closed, in order. */
  const events: string[] = [];
  /** Symbols whose stream cannot be opened. */
  const refusing = new Set<string>();
  const exchangeOf = (key: string): Exchange => {
    const [name, type] = key.split(':') as [string, MarketType];
    return {
      name,
      type,
      async listTickers() {
        const list = lists[key]!;
        return typeof list === 'function' ? list() : list;
      },
      openStream({ symbol }, handlers) {
        if (refusing.has(symbol)) throw new Error('refused\nby the exchange');
        const stream = `${name} ${symbol}`;
        streams.set(stream, handlers);
        events.push(`open ${stream}`);
        return () => {
          streams.delete(stream);
          events.push(`close ${stream}`);
        };
      },
      async *loadHole() {
        // no trades
      },
    };
  };
  const recorder = new Recorder({ storage, exchanges: venues.map(exchangeOf) });
  const chooser = new CoinChooser({ storage, recorder, limits });
  events.length = 0;
  return {
    ...{ lists, streams, events, refusing, storage, recorder, chooser },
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
  expect(logged()).toEqual([expect.stringMatching(/^OKX usdm ON-USDT-SWAP .*102.*0\.1/)]);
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

const OKX_VENUE = { exchange: 'OKX', type: 'usdm' as const };
const ON = 'ON-USDT-SWAP';
const onOkx = (price: number) => ticker(ON, 'ON', { price });

/** ON of 102 dollars and SOL, recorded on OKX by hand with a trade each. ON of Binance costs 0.1. */
function chosenByHand() {
  const parts = setup([BINANCE, OKX]);
  const { lists, streams, events, recorder } = parts;
  const sol = ticker('SOL-USDT-SWAP', 'SOL', { price: 140 }); // 1.4 times that of Binance
  const namesake = recorder.start(OKX_VENUE, onOkx(102));
  recorder.start(OKX_VENUE, sol);
  for (const { symbol } of [namesake, sol])
    streams
      .get(`OKX ${symbol}`)!
      .onTrade({ id: 1, ts: CLOCK_START, price: 102, qty: 1, side: 1 }, false);
  recorder.flush();
  events.length = 0;
  lists[BINANCE] = [crypto('ONUSDT', 'ON', 100 * M, 0.1), crypto('SOLUSDT', 'SOL', 100 * M)];
  lists[OKX] = [onOkx(102), sol];
  return { ...parts, namesake };
}
const REFUSED = expect.stringMatching(/^OKX usdm ON-USDT-SWAP .*102.*0\.1/) as string;

it('stops a namesake chosen by hand when its coin comes in, and keeps one with a near price', async () => {
  const { events, recorded, storage, chooser, nextHour, namesake } = chosenByHand();
  await chooser.run();
  await nextHour();
  expect(recorded()).toEqual(['Binance ONUSDT', 'Binance SOLUSDT', 'OKX SOL-USDT-SWAP']);
  expect(events.filter((event) => event.includes('OKX'))).toEqual([`close OKX ${ON}`]);
  expect(logged()).toEqual([REFUSED]);
  expect(chooser.view().errors).toEqual([]);
  expect(storage.segments.list(namesake.id)).toMatchObject([{ firstId: 1, lastId: 1 }]);
  expect(storage.bars.range(namesake.id, 0, CLOCK_START + 1)).toHaveLength(1);
});

it('compares a namesake chosen by hand once the list of its exchange can be read', async () => {
  const { lists, events, recorded, chooser } = chosenByHand();
  const listed = lists[OKX]!;
  lists[OKX] = failing('OKX 503');
  // The coins come in with the first check, and OKX answers at the third.
  await chooser.run();
  clock.passedMs += 5 * MINUTE;
  await chooser.run();
  expect(recorded()).toContain(`OKX ${ON}`);
  lists[OKX] = listed;
  clock.passedMs += 5 * MINUTE;
  await chooser.run();
  expect(events.filter((event) => event.includes('OKX'))).toEqual([`close OKX ${ON}`]);
  expect(logged().filter((text) => text.includes(ON))).toEqual([REFUSED]);
});

it('goes on with a namesake chosen by hand while Binance gives no price to compare with', async () => {
  const { lists, recorded, chooser } = chosenByHand();
  const { [BINANCE]: onBinance, [OKX]: onOther } = lists;
  lists[OKX] = failing('OKX 503');
  await chooser.run();
  lists[BINANCE] = [crypto('SOLUSDT', 'SOL', 100 * M)];
  lists[OKX] = onOther!;
  clock.passedMs += HOUR;
  await chooser.run();
  expect(recorded()).toContain(`OKX ${ON}`);
  lists[BINANCE] = onBinance!;
  clock.passedMs += HOUR;
  await chooser.run();
  expect(recorded()).not.toContain(`OKX ${ON}`);
});

it('stops a namesake chosen by hand at the next check when that fails at first', async () => {
  const { recorded, storage, chooser } = chosenByHand();
  const { stop } = storage.markets;
  let isFailing = true;
  vi.spyOn(storage.markets, 'stop').mockImplementation((id) => {
    if (isFailing) throw new Error('disk full');
    stop.call(storage.markets, id);
  });
  await chooser.run();
  expect(chooser.view().errors).toContain(`OKX usdm ${ON}: disk full`);
  isFailing = false;
  clock.passedMs += 5 * MINUTE;
  await chooser.run();
  expect(recorded()).toEqual(['Binance ONUSDT', 'Binance SOLUSDT', 'OKX SOL-USDT-SWAP']);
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

it('stops USD-M tickers chosen by hand, but not spot, COIN-M or an exchange that is not connected', async () => {
  const storage = openMemory();
  const venues = [...ALL, 'Binance:spot', 'Binance:coinm', 'Gate:usdm'];
  const before = setup(venues, storage);
  const btc = ticker('BTC', 'BTC');
  before.recorder.start({ exchange: 'OKX', type: 'usdm' }, btc);
  before.recorder.start({ exchange: 'Binance', type: 'spot' }, btc);
  before.recorder.start({ exchange: 'Binance', type: 'coinm' }, btc);
  before.recorder.start({ exchange: 'Gate', type: 'usdm' }, btc);
  before.recorder.close();

  const { lists, chooser, recorder } = setup(venues.slice(0, -1), storage);
  const names = () =>
    recorder.markets().map(({ exchange, type, symbol }) => [exchange, type, symbol].join(' '));
  lists[BINANCE] = failing('no connection');
  await chooser.run();
  expect(names()).toHaveLength(6); // not before a check succeeds
  lists[BINANCE] = [crypto('ETHUSDT', 'ETH', 100 * M)];
  clock.passedMs += 5 * MINUTE;
  await chooser.run();
  expect(names()).toEqual([
    'Binance usdm ETHUSDT',
    'Binance spot BTC',
    'Binance coinm BTC',
    'Gate usdm BTC',
  ]);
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
  // The recorder keeps a list that is not empty for 10 min.
  if (error.endsWith('crypto')) {
    await chooser.run();
    clock.passedMs += 5 * MINUTE;
  }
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
  expect(chooser.view()).toMatchObject({ checkedTs: Date.now(), errors: ['OKX: OKX 503'] });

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
    const ask = vi.spyOn(recorder, 'tickers');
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
  const error = 'OKX usdm PEPE-USDT-SWAP ×1000: refused by the exchange';
  expect(chooser.view().errors).toEqual([error]);
  expect(logged()).toEqual([error]);
  refusing.clear();
  clock.passedMs += 5 * MINUTE;
  await chooser.run();
  expect(recorded()).toContain('OKX PEPE-USDT-SWAP');
  expect(chooser.view().errors).toEqual([]);
});

it('stops a ticker chosen by hand in its own unit before it starts in that of Binance', async () => {
  const { lists, events, chooser, recorder, storage } = setup([BINANCE, HYPERLIQUID]);
  const pepe = ticker('kPEPE', 'PEPE', { price: 0.1 });
  const old = recorder.start({ exchange: 'Hyperliquid', type: 'usdm' }, pepe);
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
  expect(storage.markets.nameOf(old.id)).toBe('Hyperliquid usdm kPEPE');
  expect(storage.markets.nameOf(now.id)).toBe('Hyperliquid usdm kPEPE ×1000');
});

it('gives a recorded ticker the name of its coin without a new stream', async () => {
  const { lists, events, chooser, recorder } = setup([BINANCE, BYBIT]);
  const venue = { exchange: 'Bybit', type: 'usdm' as const };
  const old = recorder.start(venue, ticker('SHIB1000USDT', 'SHIB1000'));
  events.length = 0;
  lists[BINANCE] = [crypto('1000SHIBUSDT', '1000SHIB', 100 * M)];
  lists[BYBIT] = [ticker('SHIB1000USDT', '1000SHIB')];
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
    checkedTs: CLOCK_START,
    errors: [],
  });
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
