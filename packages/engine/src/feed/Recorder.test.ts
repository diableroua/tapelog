import { setImmediate } from 'node:timers/promises';
import type { MarketType, Ticker } from '@tapelog/contracts';
import type { Exchange, StreamHandlers, TradePoint } from '@tapelog/exchanges';
import { DAY, HOUR, MINUTE, SECOND } from '@tapelog/core';
import { afterEach, expect, it, vi } from 'vitest';
import type { Storage } from '../storage/index.ts';
import { CLOCK_START, clock, freezeClock } from '../testing/clock.ts';
import { market as btc } from '../testing/market.ts';
import { openMemory } from '../testing/openMemory.ts';
import { Feed } from './Feed.ts';
import { Recorder } from './Recorder.ts';

const ticker: Ticker = {
  symbol: 'SOLUSDC',
  base: 'SOL',
  contractSize: null,
  tickSize: 0.01,
  price: 60,
  volumeUsd: 1,
};
const venue = (exchange: string, type: MarketType) => ({ exchange, type });
afterEach(() => vi.restoreAllMocks());

/** Exchanges named by `name:type`. Open streams and the stored trade each started after are kept by `name:type:symbol`. */
function setup(venues = ['Binance:usdm', 'OKX:usdm', 'Bybit:usdm'], storage = openMemory()) {
  const streams = new Map<string, StreamHandlers>();
  const afters = new Map<string, TradePoint | undefined>();
  const exchangeOf = (key: string): Exchange => {
    const [name, type] = key.split(':') as [string, MarketType];
    return {
      name,
      type,
      listTickers: vi.fn(async () => [ticker]),
      openStream(instrument, handlers, after) {
        const stream = `${key}:${instrument.symbol}`;
        streams.set(stream, handlers);
        afters.set(stream, after);
        return () => {
          streams.delete(stream);
        };
      },
      async *loadHole() {
        // no trades
      },
    };
  };
  const exchanges = venues.map(exchangeOf);
  return { streams, afters, exchanges, storage, recorder: new Recorder({ storage, exchanges }) };
}

it('records started tickers until they are stopped', () => {
  const { streams, storage, exchanges, recorder } = setup();
  expect([...streams.keys()]).toEqual(['Binance:usdm:BTCUSDT', 'Binance:usdm:ETHUSDT']);

  const okx = recorder.start(venue('OKX', 'usdm'), ticker);
  expect(okx).toMatchObject({
    id: 2,
    exchange: 'OKX',
    type: 'usdm',
    base: 'SOL',
    baseStep: 0.01,
    steps: [0.01, 0.02, 0.05, 0.1, 0.2],
  });
  expect(recorder.start(venue('OKX', 'usdm'), ticker)).toEqual(okx);
  expect(recorder.start(venue('Bybit', 'usdm'), ticker).id).toBe(3);

  const stream = streams.get('OKX:usdm:SOLUSDC')!;
  stream.onState(true);
  stream.onTrade({ id: 1, ts: 1000, price: 60, qty: 1, side: 1 }, false);
  recorder.flush();
  const statusOf = (id: number) => recorder.status().find((item) => item.market === id);
  expect(statusOf(2)).toMatchObject({ connected: true, price: 60 });
  expect(statusOf(3)).toMatchObject({ connected: false, price: null });

  recorder.stop(2);
  expect(statusOf(2)).toBeUndefined();
  expect(streams.has('OKX:usdm:SOLUSDC')).toBe(false);
  expect(storage.segments.list(2)).toHaveLength(1);
  expect(recorder.markets().map((market) => market.id)).toEqual([0, 1, 3]);
  expect(recorder.start(venue('OKX', 'usdm'), ticker)).toEqual(okx);

  recorder.close();
  expect(streams.size).toBe(0);
  const restarted = new Recorder({ storage, exchanges });
  expect(restarted.markets()).toHaveLength(4);
  expect(streams.size).toBe(4);
});

it('records nothing when only a stopped COIN-M ticker is stored', () => {
  // The upgrade to version 8 leaves this of a database that recorded only COIN-M.
  const storage = openMemory();
  const id = storage.markets.add({ ...btc, type: 'coinm', symbol: 'BTCUSD_PERP' });
  for (const stopped of [0, 1, id]) storage.markets.stop(stopped);
  const { streams, recorder } = setup(undefined, storage);
  expect(recorder.markets()).toEqual([]);
  expect(recorder.status()).toEqual([]);
  expect(recorder.flush()).toEqual([]);
  expect(streams.size).toBe(0);
  recorder.close();
});

it('records a ticker in one unit at a time, the old one stopped before the new one starts', async () => {
  const venues = ['Binance:usdm', 'Hyperliquid:usdm', 'OKX:usdm', 'Bybit:usdm'];
  const { streams, exchanges, storage, recorder } = setup(venues);
  const hyperliquid = venue('Hyperliquid', 'usdm');
  // Other tickers, two of them with the same symbol: they go on.
  const others = [
    recorder.start(venue('OKX', 'usdm'), ticker),
    recorder.start(venue('Bybit', 'usdm'), ticker),
    recorder.start(hyperliquid, { ...ticker, symbol: 'ETH' }),
  ];
  expect(others.map(({ id }) => id)).toEqual([2, 3, 4]);

  const key = 'Hyperliquid:usdm:SOLUSDC';
  const events: string[] = [];
  const { openStream } = exchanges[1]!;
  exchanges[1]!.openStream = (instrument, handlers, after) => {
    if (streams.has(key)) throw new Error('streamed already');
    events.push(`open after ${after?.id}`);
    const close = openStream(instrument, handlers, after);
    return () => {
      events.push(`close with ${storage.markets.ids().length} stored`);
      close();
    };
  };
  const own = recorder.start(hyperliquid, ticker);
  expect(own.id).toBe(5);
  streams.get(key)!.onTrade({ id: 7, ts: 1000, price: 60, qty: 1, side: 1 }, false);

  const converted = recorder.start(hyperliquid, ticker, { base: '1000SOL', scale: 1000 });
  expect(converted).toMatchObject({ id: 6, base: '1000SOL', scale: 1000, tickSize: 10 });
  // Six markets were stored at the close: the new one was not among them yet.
  expect(events).toEqual(['open after undefined', 'close with 6 stored', 'open after undefined']);
  const ids = () => recorder.markets().map(({ id }) => id);
  const statusIds = () => recorder.status().map(({ market }) => market);
  expect(ids()).toEqual([0, 1, 2, 3, 4, 6]);
  expect(statusIds()).toEqual([0, 1, 2, 3, 4, 6]);
  expect(storage.segments.list(5)).toMatchObject([{ firstId: 7, lastId: 7 }]);

  // Back to its own unit: the first market goes on after its last trade.
  expect(recorder.start(hyperliquid, ticker)).toEqual(own);
  expect(events.slice(3)).toEqual(['close with 7 stored', 'open after 7']);
  expect(ids()).toEqual([0, 1, 2, 3, 4, 5]);
  recorder.close();
});

it('leaves a ticker stopped when its start fails, so that the others start again', () => {
  const venues = ['Binance:usdm', 'OKX:usdm'];
  const { exchanges, storage, recorder } = setup(venues);
  const okx = venue('OKX', 'usdm');
  recorder.start(okx, ticker); // in its own unit, recorded before the start that fails
  const failure = new Error('refused');
  exchanges[1]!.openStream = () => {
    throw failure;
  };
  const closeFeed = vi.spyOn(Feed.prototype, 'close');
  expect(() => recorder.start(okx, ticker, { base: '1000SOL', scale: 1000 })).toThrow(failure);
  // The feed of the old unit and the one made for the new unit.
  expect(closeFeed.mock.contexts.map((feed) => (feed as Feed).market.id)).toEqual([2, 3]);
  expect(recorder.markets().map(({ id }) => id)).toEqual([0, 1]);
  expect(recorder.status().map(({ market }) => market)).toEqual([0, 1]);
  recorder.close();

  const restarted = setup(venues, storage);
  expect([...restarted.streams.keys()]).toEqual(['Binance:usdm:BTCUSDT', 'Binance:usdm:ETHUSDT']);
  restarted.recorder.close();
});

it('keeps exchanges apart', async () => {
  const { streams, exchanges, recorder } = setup([
    'Binance:usdm',
    'Bybit:usdm',
    'Hyperliquid:usdm',
  ]);
  expect(recorder.venues()).toEqual([
    venue('Binance', 'usdm'),
    venue('Bybit', 'usdm'),
    venue('Hyperliquid', 'usdm'),
  ]);

  const [offered] = await recorder.tickers(venue('Bybit', 'usdm'));
  const bybit = recorder.start(venue('Bybit', 'usdm'), offered!);
  await recorder.tickers(venue('Binance', 'usdm'));
  const binance = recorder.start(venue('Binance', 'usdm'), ticker);
  expect(bybit).toMatchObject({ id: 2, exchange: 'Bybit', type: 'usdm' });
  expect(binance).toMatchObject({ id: 3, exchange: 'Binance', type: 'usdm' });
  expect(exchanges.map((exchange) => vi.mocked(exchange.listTickers).mock.calls.length)).toEqual([
    1, 1, 0,
  ]);
  expect(streams.has('Bybit:usdm:SOLUSDC') && streams.has('Binance:usdm:SOLUSDC')).toBe(true);

  streams
    .get('Bybit:usdm:SOLUSDC')!
    .onTrade({ id: 'x', ts: 1000, price: 61, qty: 1, side: 1 }, false);
  recorder.flush();
  const priceOf = (id: number) => recorder.status().find((item) => item.market === id)?.price;
  expect([priceOf(2), priceOf(3)]).toEqual([61, null]);
  await expect(recorder.tickers(venue('OKX', 'usdm'))).rejects.toThrow('OKX usdm is not connected');
});

/** Nothing stored, and no connection. */
const idle = (market: number) => ({
  market,
  connected: false,
  lastTs: null,
  price: null,
  loadingTs: null,
  dataFromTs: null,
  gaps: [],
});

it('skips a stored ticker whose exchange is not connected', () => {
  freezeClock();
  const storage = openMemory();
  const { recorder: first } = setup(['Binance:usdm', 'Bybit:usdm'], storage);
  first.start(venue('Bybit', 'usdm'), ticker);
  first.close();
  storage.markets.stop(1);
  const { id, steps, ...eth } = { ...btc, symbol: 'ETHUSDT', base: '1000ETH', scale: 1000 };
  storage.markets.add(eth);

  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { streams, recorder } = setup(['Bybit:usdm'], storage);
  expect(log.mock.calls.map(([text]) => text)).toEqual([
    'Binance usdm BTCUSDT is not recorded: its exchange is not connected',
    'Binance usdm ETHUSDT ×1000 is not recorded: its exchange is not connected',
  ]);
  log.mockRestore();
  expect([...streams.keys()]).toEqual(['Bybit:usdm:SOLUSDC']);
  expect(recorder.status()).toEqual([
    expect.objectContaining({ market: 2, connected: false, error: null }),
    { ...idle(0), error: 'Binance usdm is not connected' },
    { ...idle(3), error: 'Binance usdm is not connected' },
  ]);
  expect(recorder.markets().map((market) => market.id)).toEqual([0, 2, 3]);
  recorder.stop(0);
  expect(recorder.status().map((item) => item.market)).toEqual([2, 3]);
});

it('asks for tickers again after a failure', async () => {
  const { exchanges, recorder } = setup();
  vi.mocked(exchanges[1]!.listTickers).mockRejectedValueOnce(new Error('no connection'));
  await expect(recorder.tickers(venue('OKX', 'usdm'))).rejects.toThrow('no connection');
  expect(await recorder.tickers(venue('OKX', 'usdm'))).toEqual([ticker]);
});

it('keeps a list of tickers for 10 min, but asks again after an empty one', async () => {
  freezeClock();
  const { exchanges, recorder } = setup();
  const okx = venue('OKX', 'usdm');
  const { listTickers } = exchanges[1]!;
  vi.mocked(listTickers).mockResolvedValueOnce([]);
  expect(await recorder.tickers(okx)).toEqual([]);
  // Asked for by two at once: one request.
  expect(await Promise.all([recorder.tickers(okx), recorder.tickers(okx)])).toEqual([
    [ticker],
    [ticker],
  ]);
  clock.passedMs += 10 * MINUTE - 1;
  await recorder.tickers(okx);
  expect(listTickers).toHaveBeenCalledTimes(2);
  clock.passedMs += 1;
  await recorder.tickers(okx);
  expect(listTickers).toHaveBeenCalledTimes(3);
  // A clock set back must not keep the list until it has caught up.
  clock.passedMs -= DAY;
  await recorder.tickers(okx);
  expect(listTickers).toHaveBeenCalledTimes(4);
});

it('does not offer a ticker without a price, and asks again after a list with none', async () => {
  const { exchanges, recorder } = setup();
  const okx = venue('OKX', 'usdm');
  const { listTickers } = exchanges[1]!;
  const unpriced = { ...ticker, symbol: 'NEWUSDT', price: null };
  vi.mocked(listTickers).mockResolvedValueOnce([unpriced]);
  expect(await recorder.tickers(okx)).toEqual([]);
  vi.mocked(listTickers).mockResolvedValueOnce([
    unpriced,
    ticker,
    { ...ticker, symbol: 'ODDUSDT', tickSize: null },
    { ...ticker, symbol: 'LOSTUSDT', volumeUsd: null },
  ]);
  expect(await recorder.tickers(okx)).toEqual([ticker]);
  expect(listTickers).toHaveBeenCalledTimes(2);
  // Who needs to tell it from a ticker that is not listed gets it too.
  expect((await recorder.listed(okx)).map(({ symbol }) => symbol)).toContain('NEWUSDT');
});

it('starts a stream after the last stored trade of its market', () => {
  const { streams, afters, storage, recorder } = setup(['Bybit:usdm']);
  recorder.start(venue('Bybit', 'usdm'), ticker);
  expect(afters.get('Bybit:usdm:SOLUSDC')).toBeUndefined();
  const stream = streams.get('Bybit:usdm:SOLUSDC')!;
  stream.onTrade({ id: 'x', ts: 1000, price: 61, qty: 1, side: 1 }, false);
  stream.onTrade({ id: 'y', ts: 2000, price: 61, qty: 1, side: 1 }, true);
  recorder.stop(2);

  recorder.start(venue('Bybit', 'usdm'), ticker);
  expect(afters.get('Bybit:usdm:SOLUSDC')).toEqual({ id: 'y', ts: 2000 });
  recorder.close();
  const restarted = setup(['Bybit:usdm'], storage);
  expect(restarted.afters.get('Bybit:usdm:SOLUSDC')).toEqual({ id: 'y', ts: 2000 });
});

it('gives all gaps without reading stored segments at every status', () => {
  freezeClock();
  const storage = openMemory();
  storage.segments.add(0, { firstId: 1, lastId: 2, fromTs: 0, toTs: DAY });
  storage.segments.add(0, { firstId: 3, lastId: 4, fromTs: 5 * DAY, toTs: 6 * DAY });
  storage.segments.add(1, { firstId: 1, lastId: 2, fromTs: 5 * DAY, toTs: 6 * DAY });
  const { recorder } = setup(['Bybit:usdm'], storage); // markets 0 and 1 are of Binance
  const list = vi.spyOn(storage.segments, 'list');
  const gapsOf = (id: number) => recorder.status().find((item) => item.market === id)!.gaps;
  // The exchange is not connected: the time since its last trade is missing too.
  expect(gapsOf(0)).toEqual([
    { fromTs: DAY, toTs: 5 * DAY },
    { fromTs: 6 * DAY, toTs: 10 * DAY },
  ]);
  expect(recorder.offline(0)).toEqual([{ fromTs: 0, toTs: 10 * DAY }]);
  expect(list).not.toHaveBeenCalled();
  list.mockRestore();
  recorder.close();
});

it('counts the time without a connection since the last trade as missing, but not a quiet market', () => {
  freezeClock();
  const storage = openMemory();
  storage.segments.add(1, { firstId: 1, lastId: 2, fromTs: 5 * DAY, toTs: 6 * DAY });
  const { streams, recorder } = setup(['Binance:usdm'], storage);
  const stream = streams.get('Binance:usdm:ETHUSDT')!;
  const gaps = () => recorder.status().find((item) => item.market === 1)!.gaps;
  const now = () => Date.now();
  // A restart after downtime: the downtime is missing until the first trade comes.
  clock.passedMs += SECOND;
  stream.onState(true);
  const restart = { fromTs: 6 * DAY, toTs: now() };
  expect(gaps()).toEqual([restart]);
  clock.passedMs += HOUR; // quiet, but connected
  expect(gaps()).toEqual([restart]);
  expect(recorder.offline(1)).toEqual([restart]);

  stream.onTrade({ id: 3, ts: now(), price: 60, qty: 1, side: 1 }, false);
  recorder.flush(); // a new segment: read once, and the spans before it are forgotten
  expect(recorder.offline(1)).toEqual([]);
  const reads = vi.spyOn(storage.segments, 'list');
  clock.passedMs += SECOND;
  stream.onTrade({ id: 4, ts: now(), price: 60, qty: 1, side: 1 }, true);
  recorder.flush();
  const lastTs = now();
  expect(gaps()).toEqual([{ fromTs: 6 * DAY, toTs: lastTs - SECOND }]);

  // A reconnection of 2 s on a quiet market is a short gap.
  clock.passedMs += MINUTE;
  stream.onState(false);
  const droppedTs = now();
  clock.passedMs += 2 * SECOND;
  stream.onState(true);
  clock.passedMs += MINUTE;
  expect(gaps().at(-1)).toEqual({ fromTs: droppedTs, toTs: droppedTs + 2 * SECOND });
  // Disconnected now: missing up to now.
  stream.onState(false);
  clock.passedMs += MINUTE;
  expect(gaps().slice(-2)).toEqual([
    { fromTs: droppedTs, toTs: droppedTs + 2 * SECOND },
    { fromTs: now() - MINUTE, toTs: now() },
  ]);
  expect(reads.mock.calls.filter(([market]) => market === 1)).toEqual([]);
  recorder.close();
});

it('keeps the gap of a reconnection shorter than a flush', () => {
  freezeClock();
  const storage = openMemory();
  const { streams, recorder } = setup(['Binance:usdm'], storage);
  const stream = streams.get('Binance:usdm:ETHUSDT')!;
  stream.onState(true);
  stream.onTrade({ id: 1, ts: Date.now(), price: 60, qty: 1, side: 1 }, false);
  recorder.flush();
  clock.passedMs += 100;
  stream.onTrade({ id: 2, ts: Date.now(), price: 60, qty: 1, side: 1 }, true); // saved only at the next flush
  clock.passedMs += 100;
  stream.onState(false);
  clock.passedMs += 200;
  stream.onState(true);
  recorder.flush();
  const span = { fromTs: CLOCK_START + 200, toTs: CLOCK_START + 400 };
  expect(recorder.offline(1)).toEqual([span]);
  expect(
    recorder
      .status()
      .find((item) => item.market === 1)!
      .gaps.at(-1),
  ).toEqual(span);
  recorder.close();
});

/** Lets a cleaning and the loading of the feeds finish. */
async function finishWork() {
  for (let i = 0; i < 50; i++) await setImmediate();
}

it('records a ticker in the unit of another exchange, also after a restart', async () => {
  freezeClock();
  const venues = ['Binance:usdm', 'OKX:usdm'];
  const { streams, storage, exchanges, recorder } = setup(venues);
  const key = 'OKX:usdm:PEPE-USDT-SWAP';
  const pepe: Ticker = {
    ...{ symbol: 'PEPE-USDT-SWAP', base: 'PEPE', contractSize: 10_000_000 },
    ...{ tickSize: 1e-10, price: 0.0000037161, volumeUsd: 1 },
  };
  const unit = { base: '1000PEPE', scale: 1000 };
  const open = vi.spyOn(exchanges[1]!, 'openStream');
  const market = recorder.start(venue('OKX', 'usdm'), pepe, unit);
  // 0.02% of 0.0037161 is 7.4e-7. The round numbers around it are 5e-7 and 1e-6, and 1e-6 is closer by ratio.
  expect(market).toMatchObject({
    ...{ id: 2, exchange: 'OKX', type: 'usdm', symbol: 'PEPE-USDT-SWAP', contractSize: 10_000_000 },
    ...{ base: '1000PEPE', scale: 1000, tickSize: 1e-7, baseStep: 0.000001 },
  });
  expect(recorder.start(venue('OKX', 'usdm'), pepe, unit)).toEqual(market);
  expect(open).toHaveBeenCalledTimes(1);

  // 2 000 000 coins at 0.0000037161 are 7.4322 dollars, and 0.0037161 lies in the level 3716 of 0.000001.
  const trade = { id: 1, ts: CLOCK_START, price: 0.0000037161, qty: 2_000_000, side: 1 as const };
  streams.get(key)!.onTrade(trade, false);
  recorder.flush();
  const closes = () =>
    storage.bars.range(2, 0, CLOCK_START + HOUR).map(({ ts, close }) => [ts - CLOCK_START, close]);
  expect(closes()).toEqual([[0, 0.0037161]]);
  const [volume] = storage.bars.volumes(2, 0, CLOCK_START + HOUR, 1);
  expect(volume).toMatchObject({ level: 3716, trades: 1 });
  expect(volume!.buyUsd).toBeCloseTo(7.4322, 10);
  recorder.close();

  const restarted = setup(venues, storage);
  expect(restarted.recorder.markets()[2]).toEqual(market);
  // The trade of the hole between the two live ones is converted too.
  restarted.exchanges[1]!.loadHole = async function* () {
    yield [{ ...trade, id: 2, ts: CLOCK_START + SECOND, price: 0.0000037162 }];
  };
  const later = { ...trade, id: 3, ts: CLOCK_START + 2 * SECOND, price: 0.0000037163 };
  restarted.streams.get(key)!.onTrade(later, false);
  restarted.recorder.flush();
  await finishWork();
  expect(closes()).toEqual([
    [0, 0.0037161],
    [SECOND, 0.0037162],
    [2 * SECOND, 0.0037163],
  ]);
  restarted.recorder.close();
});

/** What a cleaning at the start of the clock keeps begins here: 7 days and 1 hour before it. */
const KEPT_FROM = 2 * DAY + 23 * HOUR;

/** A segment of ETHUSDT from 20 h before the kept time to 1 h after it, with a bar in each hour. */
function storeOld(storage: Storage) {
  const fromTs = KEPT_FROM - 20 * HOUR;
  const toTs = KEPT_FROM + HOUR;
  const bars = Array.from({ length: 22 }, (_, i) => ({
    ts: fromTs + i * HOUR,
    ...{ open: 60, high: 60, low: 60, close: 60 },
  }));
  const trades = { firstId: 1, lastId: 22, fromTs, toTs };
  storage.save(1, { trades, bars, cells: [], series: [], ranks: [] }, undefined);
}

it('a ticker silent for 8 days continues its segment', async () => {
  freezeClock();
  const storage = openMemory();
  const old = { firstId: 1, lastId: 2, fromTs: 8 * DAY, toTs: 9 * DAY };
  storage.segments.add(1, old);
  const { streams, recorder } = setup(['Binance:usdm'], storage);
  const stream = streams.get('Binance:usdm:ETHUSDT')!;
  const status = () => recorder.status().find((item) => item.market === 1)!;
  stream.onState(true);
  stream.onTrade({ id: 5, ts: CLOCK_START, price: 60, qty: 1, side: 1 }, false);
  recorder.flush();
  await finishWork();
  // A gap of a day is never filled: only the cleaning makes the feed read its segments again.
  expect(status()).toMatchObject({
    dataFromTs: old.fromTs,
    gaps: [{ fromTs: old.toTs, toTs: CLOCK_START }],
  });
  const { id } = storage.segments.list(1).at(-1)!;

  clock.passedMs += 8 * DAY;
  recorder.flush();
  await finishWork();
  expect(status()).toMatchObject({ dataFromTs: CLOCK_START, gaps: [] });
  const ts = Date.now();
  stream.onTrade({ id: 6, ts, price: 60, qty: 1, side: 1 }, true);
  recorder.flush();
  expect(storage.segments.list(1)).toEqual([
    { id, firstId: 5, lastId: 6, fromTs: CLOCK_START, toTs: ts },
  ]);
  const volumes = storage.bars.volumes(1, 0, ts + HOUR, 1);
  expect(volumes.map(({ trades }) => trades)).toEqual([1]);
  expect(status()).toMatchObject({ dataFromTs: CLOCK_START, gaps: [] });
  recorder.close();
});

it('a ticker silent for 8 days goes on after its last trade when it is recorded again', async () => {
  // Design, Deleting: the stream continues after the last trade of the last segment, so that nothing passes twice.
  freezeClock();
  const storage = openMemory();
  const key = 'Binance:usdm:ETHUSDT';
  const before = setup(['Binance:usdm'], storage);
  before.streams.get(key)!.onTrade({ id: 5, ts: CLOCK_START, price: 60, qty: 1, side: 1 }, false);
  before.recorder.flush();
  await finishWork();
  clock.passedMs += 8 * DAY;
  before.recorder.flush();
  await finishWork();
  expect(storage.bars.firstTs(1)).toBeUndefined(); // cleaned
  before.recorder.close();

  const { afters, streams, recorder } = setup(['Binance:usdm'], storage);
  expect(afters.get(key)).toEqual({ id: 5, ts: CLOCK_START });
  const ts = Date.now();
  streams.get(key)!.onTrade({ id: 6, ts, price: 60, qty: 1, side: 1 }, true);
  recorder.flush();
  await finishWork();
  expect(storage.segments.list(1)).toMatchObject([{ firstId: 5, lastId: 6, toTs: ts }]);
  const volumes = storage.bars.volumes(1, 0, ts + HOUR, 1);
  expect(volumes.map(({ trades }) => trades)).toEqual([1]);
  recorder.close();
});

it('cleans a ticker whose exchange is not connected, and shows its new start', async () => {
  freezeClock();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const storage = openMemory();
  storeOld(storage);
  const { recorder } = setup(['Bybit:usdm'], storage);
  recorder.flush();
  await finishWork();
  expect(storage.bars.firstTs(1)).toBe(KEPT_FROM);
  expect(recorder.status().find((item) => item.market === 1)).toMatchObject({
    dataFromTs: KEPT_FROM,
    gaps: [{ fromTs: KEPT_FROM + HOUR, toTs: CLOCK_START }],
  });
  recorder.close();
});

it('cleans a ticker that is stopped and started again meanwhile', async () => {
  freezeClock();
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const storage = openMemory();
  storeOld(storage);
  const { recorder } = setup(['Binance:usdm'], storage);
  recorder.flush();
  recorder.stop(1);
  recorder.start(venue('Binance', 'usdm'), { ...ticker, symbol: 'ETHUSDT' });
  expect(storage.bars.firstTs(1)).toBeLessThan(KEPT_FROM); // still being cleaned
  await finishWork();
  expect(storage.bars.firstTs(1)).toBe(KEPT_FROM);
  expect(recorder.status().find((item) => item.market === 1)!.dataFromTs).toBe(KEPT_FROM);
  expect(log).not.toHaveBeenCalled();
  recorder.close();
});

it('does not touch the storage after it is closed in the middle of a cleaning', async () => {
  freezeClock();
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const storage = openMemory();
  storeOld(storage);
  const { recorder } = setup(['Binance:usdm'], storage);
  recorder.flush();
  recorder.close();
  expect(storage.bars.firstTs(1)).toBeLessThan(KEPT_FROM);
  storage.close();
  await finishWork();
  expect(log).not.toHaveBeenCalled();
});
