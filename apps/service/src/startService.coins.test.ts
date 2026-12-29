import { DatabaseSync } from 'node:sqlite';
import { setImmediate } from 'node:timers/promises';
import type { Ticker } from '@tapelog/contracts';
import { openStorage } from '@tapelog/engine';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startService } from './startService.ts';
import { openDatabase } from './storage/index.ts';

/** What Binance USD-M lists, how often it was asked, and the streams open on all exchanges. */
const fake = vi.hoisted(() => ({
  list: async (): Promise<unknown[]> => [],
  asked: 0,
  streams: new Set<string>(),
}));

// The whole service with fake exchanges and a database in memory: no file, no network, no worker.
vi.mock('node:fs', async (original) => ({
  ...(await original<typeof import('node:fs')>()),
  mkdirSync: vi.fn(),
}));
vi.mock('./stampLines.ts');
vi.mock('./storage/index.ts', () => ({ lockDatabase: () => () => {}, openDatabase: vi.fn() }));
vi.mock('./levels/index.ts');
vi.mock('@tapelog/exchanges', async (original) => {
  const exchange = (name: string) =>
    class {
      name = name;

      listTickers = async () => {
        if (name !== 'Binance') return [{ symbol: 'OTHER', base: 'OTHER' }];
        fake.asked += 1;
        return fake.list();
      };

      openStream = ({ symbol }: { symbol: string }) => {
        fake.streams.add(symbol);
        return () => fake.streams.delete(symbol);
      };
    };
  return {
    ...(await original<typeof import('@tapelog/exchanges')>()),
    BinanceExchange: exchange('Binance'),
    OkxExchange: exchange('OKX'),
    BybitExchange: exchange('Bybit'),
    HyperliquidExchange: exchange('Hyperliquid'),
  };
});

const HOUR = 3_600_000;
const START = Date.UTC(2026, 11, 28, 12);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: START });
  vi.spyOn(process, 'on').mockReturnThis(); // its handlers would stay in the test process
  vi.spyOn(process, 'exit').mockImplementation((() => {}) as never);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  fake.asked = 0;
  fake.streams.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const crypto = (base: string, volumeUsd: number): Ticker => ({
  ...{ symbol: `${base}USDT`, base, contractSize: null, tickSize: 0.1, price: 100 },
  ...{ volumeUsd, isCrypto: true },
});

/** The timer of the service fires once, and what it began ends: it waits for nothing but turns of the event loop. */
async function tick() {
  vi.advanceTimersByTime(500);
  for (let i = 0; i < 50; i++) await setImmediate();
}

async function start() {
  const storage = openStorage(new DatabaseSync(':memory:'));
  vi.mocked(openDatabase).mockReturnValue(storage);
  const { url, stop } = await startService({ port: 0, origins: [] });
  return { url, stop, storage };
}

it('connects the four exchanges, Binance first', async () => {
  const { url, stop } = await start();
  try {
    const names = ['Binance', 'OKX', 'Bybit', 'Hyperliquid'];
    expect(await (await fetch(`${url}/api/exchanges`)).json()).toEqual(names);
  } finally {
    stop();
  }
});

it('knows the exchanges by the names of their real connectors', async () => {
  // The fakes above only repeat these names.
  const real = await vi.importActual<typeof import('@tapelog/exchanges')>('@tapelog/exchanges');
  const connectors = [
    new real.BinanceExchange({} as ConstructorParameters<typeof real.BinanceExchange>[0]),
    new real.OkxExchange(),
    new real.BybitExchange(),
    new real.HyperliquidExchange(),
  ];
  expect(connectors.map(({ name }) => name)).toEqual(['Binance', 'OKX', 'Bybit', 'Hyperliquid']);
});

it('checks the coins at the start and every hour, by the limits of the environment', async () => {
  vi.stubEnv('TAPELOG_COIN_IN_USD', '300');
  vi.stubEnv('TAPELOG_COIN_OUT_USD', '200');
  vi.stubEnv('TAPELOG_COIN_OUT_DAYS', '0.125'); // 3 h
  fake.list = async () => [crypto('LOW', 299), crypto('SOL', 300), crypto('XRP', 300)];
  const { stop } = await start();
  try {
    await tick();
    expect([...fake.streams].sort()).toEqual(['SOLUSDT', 'XRPUSDT']);
    await tick();
    expect(fake.asked).toBe(1);

    fake.list = async () => [crypto('SOL', 199), crypto('XRP', 200)];
    // The first check below has counted nothing, the fourth 3 h.
    for (let check = 1; check <= 3; check++) {
      vi.setSystemTime(START + check * HOUR);
      await tick();
      expect(fake.asked).toBe(1 + check);
    }
    expect([...fake.streams].sort()).toEqual(['SOLUSDT', 'XRPUSDT']);
    vi.setSystemTime(START + 4 * HOUR);
    await tick();
    expect([...fake.streams]).toEqual(['XRPUSDT']);
  } finally {
    stop();
  }
});

it('starts and writes nothing when it is stopped while a check waits for Binance', async () => {
  const { promise, resolve } = Promise.withResolvers<Ticker[]>();
  fake.list = () => promise;
  const { stop, storage } = await start();
  const replace = vi.spyOn(storage.coins, 'replace');
  await tick();
  expect(fake.asked).toBe(1);
  stop();
  resolve([crypto('SOL', 100_000_000)]);
  await tick();
  vi.setSystemTime(START + HOUR);
  await tick();
  expect(fake.asked).toBe(1);
  expect(fake.streams.size).toBe(0);
  expect(replace).not.toHaveBeenCalled();
  // A check that goes on with the closed database would fail and say so.
  expect(console.error).not.toHaveBeenCalled();
});
