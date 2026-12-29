import { expect, it } from 'vitest';
import { parseAggTrades } from './archive/parseAggTrades.ts';
import { parseTrade } from './rest.ts';

it('reads the same trade from REST and the archive', () => {
  // The first row of the 2026-12-18 archive.
  const rest = { a: 3635854614, p: '44820.20', q: '2.280', T: 1797552000002, m: true };
  const csv = '3635854614,44820.2,2.28,8543079154,8543079176,1797552000002,true\n';
  const expected = { id: 3635854614, ts: 1797552000002, price: 44820.2, qty: 2.28, side: -1 };
  expect(parseTrade(rest)).toEqual(expected);
  expect([...parseAggTrades(Buffer.from(csv))]).toEqual([expected]);
});
