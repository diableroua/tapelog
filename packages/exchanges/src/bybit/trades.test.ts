import { expect, it } from 'vitest';
import { readFixture } from './fixtures/readFixture.ts';
import { restTrades, streamTrades, type RawRestTrade, type RawStreamTrade } from './trades.ts';

interface Answer {
  result: { list: RawRestTrade[] };
}
const rest = readFixture<Answer>('recent-trade-BTCUSDT.json').result.list;
/** Stream messages of the same minutes as the REST answer. */
const stream = readFixture<string[]>('stream-BTCUSDT.json').map(
  (text) => JSON.parse(text) as { data: RawStreamTrade[] },
);

const ID = '60e306ee-98f3-5f47-84a8-d36d6709ccf8';

it('gives the same trade from the stream and REST', () => {
  const fromStream = stream
    .flatMap(({ data }) => streamTrades(data))
    .find((trade) => trade.id === ID);
  const fromRest = restTrades(rest).find((trade) => trade.id === ID);
  const expected = { id: ID, ts: 1797843446430, price: 45429, qty: 0.004, side: 1 };
  expect(fromStream).toEqual(expected);
  expect(fromRest).toEqual(expected);
});

it('reverses REST into the order of the stream, within a millisecond too', () => {
  const ids = restTrades(rest).map((trade) => trade.id);
  const streamIds = stream.flatMap(({ data }) => data.map((trade) => trade.i));
  // REST was asked later: its newest trade had not come in the stream yet, and its oldest ms is cut to one trade.
  expect(ids.slice(0, -1)).toEqual(streamIds.slice(1));
  expect(restTrades(rest).at(-1)).toMatchObject({
    id: '85a7184e-95e0-5d1b-909d-c082cf0c9631',
    side: 1,
  });
  expect(restTrades(rest)[0]).toMatchObject({
    id: '1313c0b3-4b3f-586b-b9e4-98d3264ee06d',
    side: -1,
  });
});

it('keeps block trades as ordinary ones', () => {
  const live = stream[0]!.data.map((trade) => ({ ...trade, BT: true }));
  const listed = rest.slice(0, 3).map((trade) => ({ ...trade, isBlockTrade: true }));
  expect(streamTrades(live).map((trade) => trade.id)).toEqual(live.map((trade) => trade.i));
  expect(restTrades(listed)).toHaveLength(3);
});
