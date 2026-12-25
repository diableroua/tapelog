import { expect, it } from 'vitest';
import { parseAggTrades } from './archive/parseAggTrades.ts';
import { parseTrade } from './rest.ts';

it('reads the same spot trade from REST and the archive', () => {
  const rest = { a: 292701946, p: '44776.31000000', q: '0.00012000', T: 1797552000267, m: true };
  const csv =
    '292701946,44776.31000000,0.00012000,452307036,452307036,1797552000267771,True,True\n';
  const expected = { id: 292701946, ts: 1797552000267, price: 44776.31, qty: 0.00012, side: -1 };
  expect(parseTrade(rest, null)).toEqual(expected);
  expect([...parseAggTrades(Buffer.from(csv))]).toEqual([expected]);
});

it('turns contracts into coins worth the same', () => {
  // 10 contracts of $100 at 44748.7 are $1000.
  const rest = parseTrade({ a: 509002779, p: '44748.7', q: '10', T: 1797552000151, m: true }, 100);
  expect(rest.price * rest.qty).toBeCloseTo(1000, 9);
  const csv = '509002779,44748.7,10.0,1175020120,1175020122,1797552000151,true\n';
  expect([...parseAggTrades(Buffer.from(csv), 100)]).toEqual([rest]);
});
