import { DAY, HOUR } from '@tapelog/core';
import { expect, it } from 'vitest';
import type { Segment } from '../storage/index.ts';
import { findHole, findHoles, isShortHole } from './findHole.ts';

const segment = (id: number, fromTs: number, toTs: number): Segment => ({
  id,
  firstId: id,
  lastId: id,
  fromTs,
  toTs,
});
/** Soon after the segments: no hole between them is too old. */
const options = { nowTs: 2_000_000, rankedTs: null };
const [first, second] = [segment(2, 130_000, 200_000), segment(3, 300_000, 400_000)];
const ids = (segments: Segment[], nowTs: number) =>
  findHoles(segments, { ...options, nowTs }).map(({ right }) => right.id);

it('finds no hole before the first segment', () => {
  expect(findHole([], options)).toBeUndefined();
  expect(findHole([first], options)).toBeUndefined();
  expect(findHoles([first, second], options)).toEqual([
    { left: first, right: second, isShort: true, isLate: false },
  ]);
});

it('finds a hole of exactly 1 h, but none of 1 ms more', () => {
  const [exact, more] = [
    segment(3, 200_000 + HOUR, 5_000_000),
    segment(3, 200_001 + HOUR, 5_000_000),
  ];
  expect(findHole([first, exact], { ...options, nowTs: 5_000_000 })).toMatchObject({
    left: first,
    right: exact,
    isShort: false,
  });
  expect(findHole([first, more], { ...options, nowTs: 5_000_000 })).toBeUndefined();
});

it('lists every hole still to fill in one pass, as findHole finds them one after another', () => {
  const short = segment(4, 700_000, 800_000);
  const long = segment(5, 1_100_001, 1_200_000);
  const segments = [first, second, short, long];
  const ranked = { nowTs: 2_000_000, rankedTs: 1_150_000 };
  const holes = findHoles(segments, ranked);
  expect(holes.map(({ left, right }) => [left.id, right.id])).toEqual([
    [2, 3],
    [3, 4],
    [4, 5],
  ]);
  const skipped = new Set<Segment['firstId']>();
  for (
    let hole = findHole(segments, { ...ranked, skipped });
    hole;
    hole = findHole(segments, { ...ranked, skipped })
  ) {
    expect(hole).toEqual(holes[skipped.size]);
    skipped.add(hole.right.firstId);
  }
  expect(skipped.size).toBe(3);
  expect(
    findHoles(segments, { ...ranked, skipped: new Set([4]) }).map(({ right }) => right.id),
  ).toEqual([3, 5]);
});

it('passes over failed holes, even between trades of one millisecond', () => {
  const touching = segment(4, 400_000, 500_000);
  const segments = [first, second, touching];
  expect(findHole(segments, { ...options, skipped: new Set([3]) })).toMatchObject({
    left: second,
    right: touching,
  });
  expect(findHole(segments, { ...options, skipped: new Set([3, 4]) })).toBeUndefined();
});

it('gives up a hole 24 h after its end by the clock', () => {
  const short = segment(4, 700_000, 800_000); // exactly 5 min after the second
  const long = segment(5, 1_100_001, 1_200_000);
  // Only a little is stored after them: the clock decides.
  const segments = [second, short, long];
  expect(ids(segments, 700_000 + DAY - 1)).toEqual([4, 5]);
  expect(ids(segments, 700_000 + DAY)).toEqual([5]);
  expect(ids(segments, 1_100_001 + DAY - 1)).toEqual([5]);
  expect(ids(segments, 1_100_001 + DAY)).toEqual([]);
  // Trades after a hole say nothing about its age, even when their times are ahead of the clock.
  const stored = segment(5, 1_100_001, 1_100_001 + 2 * DAY);
  expect(ids([second, short, stored], 1_200_000)).toEqual([4, 5]);
});

it('tells holes before ranked series, which are late, from those that series wait for', () => {
  const short = segment(4, 700_000, 800_000);
  const long = segment(5, 1_100_001, 1_200_000);
  const kinds = (rankedTs: number | null) =>
    findHoles([second, short, long], { ...options, rankedTs }).map(({ isShort, isLate }) => ({
      isShort,
      isLate,
    }));
  expect(kinds(null)).toEqual([
    { isShort: true, isLate: false },
    { isShort: false, isLate: false },
  ]);
  expect(kinds(750_000)).toEqual([
    { isShort: true, isLate: true },
    { isShort: false, isLate: false },
  ]);
  expect(kinds(1_150_000)).toEqual([
    { isShort: true, isLate: true },
    { isShort: false, isLate: true },
  ]);
  // The last series before a hole becomes known 50 ms later, which can be after a very short hole.
  const near = segment(6, 200_030, 250_000);
  expect(findHole([first, near], { ...options, rankedTs: 200_050 })).toMatchObject({
    left: first,
    right: near,
    isLate: false,
  });
});

it('counts a hole as short only when the holes of the 24 h up to its end add up to 5 min at most', () => {
  const segments = [
    segment(1, 0, 1000),
    segment(2, 181_000, 200_000), // 3 min
    segment(3, 380_000, DAY + 200_000), // 3 min more: 6 min in 24 h
    segment(4, DAY + 440_000, DAY + 500_000), // 4 min, the others are more than 24 h before its end
  ];
  expect(segments.map((_, i) => isShortHole(segments, i))).toEqual([false, true, false, true]);
});
