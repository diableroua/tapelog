import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOUR } from '@tapelog/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { zipSingle } from '../archive/fixtures/zipSingle.ts';
import { archiveFolder } from '../node/index.ts';
import { BinanceExchange } from './BinanceExchange.ts';

const FIRST = 'BTCUSDT-aggTrades-2026-12-20.zip';
const SECOND = 'BTCUSDT-aggTrades-2026-12-21.zip';
const FIRST_TS = Date.parse('2026-12-20T00:00:00Z');
const SECOND_TS = Date.parse('2026-12-21T00:00:00Z');
const row = (id: number, ts: number) => `${id},45000,1,${id},${id},${ts},true\n`;

/** History from the first day on: no trade is stored before it, so no jump in ids shows a day left out. */
const hole = {
  after: undefined,
  fromTs: FIRST_TS,
  before: { id: 5, ts: SECOND_TS + 3 * HOUR },
};
let dir: string;
/** The archives that Binance has. */
let published: Record<string, Buffer>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tapelog-binance-'));
  published = {
    [FIRST]: zipSingle(row(1, FIRST_TS + HOUR) + row(2, FIRST_TS + 2 * HOUR)),
    [SECOND]: zipSingle(row(3, SECOND_TS + HOUR) + row(4, SECOND_TS + 2 * HOUR)),
  };
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-23T12:00:00Z') });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const name = url.split('/').at(-1)!;
      const zip = published[name.replace('.CHECKSUM', '')]!;
      if (!name.endsWith('.CHECKSUM')) return new Response(new Uint8Array(zip));
      return new Response(`${createHash('sha256').update(zip).digest('hex')}  ${name}`);
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

const load = async () => {
  const ids: number[] = [];
  const exchange = new BinanceExchange('usdm', archiveFolder(dir));
  for await (const batch of exchange.loadHole({ symbol: 'BTCUSDT', contractSize: null }, hole))
    ids.push(...batch.map((trade) => trade.id));
  return ids;
};

it.each([
  ['at its end', (size: number) => size - 30 - 4],
  ['past its end', () => 0xffff],
])(
  'fails on a kept archive damaged so that its data starts %s, and downloads it again',
  async (_, nameLength) => {
    const damaged = Buffer.from(published[FIRST]!);
    // The data starts after a header of 30 bytes, the file name and an extra field of 4 bytes.
    damaged.writeUInt16LE(nameLength(damaged.length), 26);
    writeFileSync(join(dir, FIRST), damaged);
    await expect(load()).rejects.toThrow('The zip is cut short or damaged');
    expect(readdirSync(dir)).toEqual([]);
    expect(await load()).toEqual([1, 2, 3, 4]);
  },
);

it('takes an archive with an empty file for a day without trades, and keeps it', async () => {
  published[FIRST] = zipSingle('');
  expect(await load()).toEqual([3, 4]);
  expect(readdirSync(dir).sort()).toEqual([FIRST, SECOND]);
});
