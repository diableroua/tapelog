import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { zipSingle } from '../../archive/fixtures/zipSingle.ts';
import { unzipRows } from '../../archive/unzipRows.ts';
import { archiveFolder } from '../../node/index.ts';
import { parseAggTrades } from './parseAggTrades.ts';

const HEADER =
  'agg_trade_id,price,quantity,first_trade_id,last_trade_id,transact_time,is_buyer_maker\n';
// The first row comes from the 2026-12-18 archive.
const ROWS =
  '3635854614,44820.2,2.28,8543079154,8543079176,1797552000002,true\n' +
  '3635854615,44820.3,0.001,8543079177,8543079177,1797552000010,false';
const EXPECTED = [
  { id: 3635854614, ts: 1797552000002, price: 44820.2, qty: 2.28, side: -1 },
  { id: 3635854615, ts: 1797552000010, price: 44820.3, qty: 0.001, side: 1 },
];

it('parses rows with and without a header', () => {
  expect([...parseAggTrades(Buffer.from(HEADER + ROWS))]).toEqual(EXPECTED);
  expect([...parseAggTrades(Buffer.from(`${ROWS}\n`))]).toEqual(EXPECTED);
});

it('reads the aggressor side in either spelling of true', () => {
  const [row] = ROWS.split('\n');
  expect([...parseAggTrades(Buffer.from(row!.replace('true', 'True')))]).toEqual([EXPECTED[0]]);
});

it('parses an archive read in several batches, with the header only in the first', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tapelog-aggtrades-'));
  try {
    // About 1 MB unpacked, so it is read in several chunks.
    const rows = Array.from(
      { length: 16_000 },
      (_, i) => `${i + 1},44820.2,0.5,${i},${i},${1797552000000 + i},${i % 2 === 0}`,
    );
    const name = 'BTCUSDT-aggTrades-2026-12-18.zip';
    writeFileSync(join(dir, name), zipSingle(HEADER + rows.join('\n')));
    const zip = await archiveFolder(dir).open(name);
    const batches = await Array.fromAsync(unzipRows(zip, (lines) => parseAggTrades(lines)));
    expect(batches.length).toBeGreaterThan(1);
    const trades = batches.flat();
    expect(trades.map((trade) => trade.id)).toEqual(rows.map((_, i) => i + 1));
    expect(trades.at(-1)).toEqual({
      id: 16_000,
      ts: 1797552015999,
      price: 44820.2,
      qty: 0.5,
      side: 1,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
