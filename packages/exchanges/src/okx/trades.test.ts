import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { parseArchive, parseTrade, type RawTrade } from './trades.ts';

const fixture = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', name));
const STREAM = fixture('stream.txt').toString().split('\n');
const REST = JSON.parse(fixture('history-trades.json').toString()) as Record<
  string,
  { data: RawTrade[] }
>;
const BTC_CONTRACT = 0.01;

const restPage = (query: string) =>
  REST[query]!.data.map((raw) => parseTrade(raw, BTC_CONTRACT)).reverse();

it('reads the same trades from the stream and REST', () => {
  const stream = STREAM.filter((line) => line.includes('"data"')).map((line) =>
    parseTrade((JSON.parse(line) as { data: RawTrade[] }).data[0]!, BTC_CONTRACT),
  );
  expect(stream).toEqual(restPage('after=3329703338&limit=3'));
  expect(stream[0]).toEqual({
    id: 3329703335,
    ts: 1797844533969,
    price: 45381.4,
    qty: 1.09 * 0.01,
    side: 1,
  });
});

it('reads the same trades from the archive and REST, enhanced liquidity ones too', () => {
  const archive = [...parseArchive(fixture('trades.csv'), BTC_CONTRACT)];
  expect(archive).toEqual([
    ...restPage('after=3322888778&limit=5'),
    ...restPage('after=3322889184&limit=1'),
  ]);
  // The last row has source 1.
  expect(archive.at(-1)).toEqual({
    id: 3322889183,
    ts: 1797696001804,
    price: 47210.1,
    qty: 24.73 * 0.01,
    side: -1,
  });
});

it('reads archive lines that end with CRLF, with or without a final line end', () => {
  const csv =
    'instrument_name,trade_id,side,price,size,created_time,source\r\nX,7,buy,2.5,3,1000,0\r\nX,8,sell,2.5,1,1001,1';
  expect([...parseArchive(Buffer.from(csv), 10)]).toEqual([
    { id: 7, ts: 1000, price: 2.5, qty: 30, side: 1 },
    { id: 8, ts: 1001, price: 2.5, qty: 10, side: -1 },
  ]);
  expect([...parseArchive(Buffer.from(`${csv}\r\n`), 10)]).toHaveLength(2);
});

it('reads the first line of a later part of a day, which has no header', () => {
  expect([...parseArchive(Buffer.from('X,9,buy,2.5,3,1002,0\r\n'), 10)]).toEqual([
    { id: 9, ts: 1002, price: 2.5, qty: 30, side: 1 },
  ]);
});
