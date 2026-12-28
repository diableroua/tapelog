import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { toTickers, type RawInstrument, type RawTicker } from './tickers.ts';

const data = <T>(name: string) =>
  (JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8')) as { data: T[] })
    .data;

it('offers live USDT swaps with sizes in coins, the most traded first', () => {
  const instruments = data<RawInstrument>('instruments.json');
  // BTC-USD-SWAP is settled in BTC, and CATERPILLAR-USDT-SWAP is not trading yet.
  expect(instruments.map((item) => item.instId)).toEqual([
    'CATERPILLAR-USDT-SWAP',
    'BTC-USD-SWAP',
    'BTC-USDT-SWAP',
    'ETH-USDT-SWAP',
  ]);
  expect(toTickers(instruments, data<RawTicker>('tickers.json'))).toEqual([
    {
      symbol: 'BTC-USDT-SWAP',
      base: 'BTC',
      contractSize: 0.01,
      tickSize: 0.1,
      price: 45400.1,
      volumeUsd: 134632.0867 * 45400.1,
    },
    {
      symbol: 'ETH-USDT-SWAP',
      base: 'ETH',
      contractSize: 0.1,
      tickSize: 0.01,
      price: 1497.75,
      volumeUsd: 4075160.787 * 1497.75,
    },
  ]);
});

it('lists a live swap without a price as one whose price is unknown', () => {
  const instruments = data<RawInstrument>('instruments.json');
  const tickers = [{ instId: 'ETH-USDT-SWAP', last: '1500', volCcy24h: '' }];
  const told = toTickers(instruments, tickers).map((item) => [
    item.symbol,
    item.price,
    item.volumeUsd,
  ]);
  expect(told).toEqual([
    ['BTC-USDT-SWAP', null, null],
    ['ETH-USDT-SWAP', 1500, null],
  ]);
  const untold = toTickers(
    instruments.map((item) => ({ ...item, tickSz: '' })),
    tickers,
  );
  expect(untold.map((item) => item.tickSize)).toEqual([null, null]);
});
