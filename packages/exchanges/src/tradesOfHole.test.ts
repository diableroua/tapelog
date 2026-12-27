import type { Trade } from '@tapelog/core';
import { expect, it } from 'vitest';
import { tradesOfHole } from './tradesOfHole.ts';

/** Two trades a second, the pair in one millisecond, with ids that are not ordered. */
const latest: Trade[] = Array.from({ length: 20 }, (_, i) => ({
  id: `t${(i * 7) % 20}`,
  ts: Math.floor(i / 2) * 1000,
  price: 1,
  qty: 1,
  side: 1,
}));
const hole = (after: number, before: number) => ({
  after: latest[after]!,
  before: latest[before]!,
});

it('gives the trades between both ends', () => {
  expect(tradesOfHole(latest, hole(1, 10), 'Test')).toEqual(latest.slice(2, 10));
});

it('gives nothing when the ends follow one another', () => {
  expect(tradesOfHole(latest, hole(3, 4), 'Test')).toEqual([]);
});

it('gives the rest of the millisecond at both ends by id', () => {
  // Trades 4 and 5 share a millisecond, and so do 10 and 11.
  expect(tradesOfHole(latest, hole(4, 11), 'Test')).toEqual(latest.slice(5, 11));
  expect(tradesOfHole(latest, hole(5, 10), 'Test')).toEqual(latest.slice(6, 10));
});

it('finds the trade before the hole in the oldest millisecond, which may be cut', () => {
  expect(tradesOfHole(latest.slice(1), hole(1, 5), 'Test')).toEqual(latest.slice(2, 5));
});

it('gives undefined when the list begins in the millisecond before the hole or later', () => {
  // The millisecond of the trade before the hole is the oldest one, so it may be cut.
  expect(tradesOfHole(latest.slice(1), hole(0, 5), 'Test')).toBeUndefined();
  expect(tradesOfHole(latest.slice(2), hole(0, 5), 'Test')).toBeUndefined();
  expect(tradesOfHole([], hole(0, 5), 'Test')).toBeUndefined();
});

it('throws without the trade before the hole when the list reaches back past its time', () => {
  // The oldest trade left is 1 s older than the missing one.
  const lacking = latest.filter((_, i) => i !== 2).slice(1);
  expect(() => tradesOfHole(lacking, hole(2, 5), 'Test')).toThrow(
    `Test has no trade ${latest[2]!.id} before the hole`,
  );
});

it('throws without the trade after the hole', () => {
  const lacking = latest.filter((_, i) => i !== 10);
  expect(() => tradesOfHole(lacking, hole(1, 10), 'Test')).toThrow(
    `Test has no trade ${latest[10]!.id} after the hole`,
  );
});
