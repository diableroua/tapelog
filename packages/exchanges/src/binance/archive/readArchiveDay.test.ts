import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOUR } from '@tapelog/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { zipSingle } from '../../archive/fixtures/zipSingle.ts';
import { archiveFolder } from '../../node/index.ts';
import { BinanceExchange } from '../BinanceExchange.ts';

const DAY = '2026-12-20';
const FILE = `BTCUSDT-aggTrades-${DAY}.zip`;
const DAY_TS = Date.parse(`${DAY}T00:00:00Z`);
const row = (id: number, ts: number) => `${id},45000,1,${id},${id},${ts},true\n`;

let dir: string;
/** The archive that Binance has. */
let published: Buffer;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tapelog-binance-'));
  published = zipSingle(row(1, DAY_TS + HOUR) + row(2, DAY_TS + 2 * HOUR));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const name = url.split('/').at(-1)!;
      if (!name.endsWith('.CHECKSUM')) return new Response(new Uint8Array(published));
      return new Response(`${createHash('sha256').update(published).digest('hex')}  ${name}`);
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

/** The ids of the day. */
const read = async () => {
  const exchange = new BinanceExchange('usdm', archiveFolder(dir));
  const batches = await exchange.readDay({ symbol: 'BTCUSDT', contractSize: null }, DAY);
  return (await Array.fromAsync(batches!)).flat().map((trade) => trade.id);
};

it.each([
  ['at its end', (size: number) => size - 30 - 4],
  ['past its end', () => 0xffff],
])(
  'fails on a kept archive damaged so that its data starts %s, and downloads it again',
  async (_, nameLength) => {
    const damaged = Buffer.from(published);
    // The data starts after a header of 30 bytes, the file name and an extra field of 4 bytes.
    damaged.writeUInt16LE(nameLength(damaged.length), 26);
    writeFileSync(join(dir, FILE), damaged);
    await expect(read()).rejects.toThrow('The zip is cut short or damaged');
    expect(readdirSync(dir)).toEqual([]);
    expect(await read()).toEqual([1, 2]);
  },
);

it('takes an archive with an empty file for a day without trades, and keeps it', async () => {
  published = zipSingle('');
  expect(await read()).toEqual([]);
  expect(readdirSync(dir)).toEqual([FILE]);
});
