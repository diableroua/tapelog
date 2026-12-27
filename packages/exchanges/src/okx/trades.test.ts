import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { parseTrade, type RawTrade } from './trades.ts';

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

it('reads enhanced liquidity trades, which have source 1, as ordinary ones', () => {
  const [trade] = restPage('after=3322889184&limit=1');
  expect(REST['after=3322889184&limit=1']!.data[0]).toMatchObject({ source: '1' });
  expect(trade).toEqual({
    id: 3322889183,
    ts: 1797696001804,
    price: 47210.1,
    qty: 24.73 * 0.01,
    side: -1,
  });
});
