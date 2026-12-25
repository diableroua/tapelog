import { DAY } from '@tapelog/core';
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
const options = { startTs: 100_000, rankedTs: null };
const [old, first, second] = [
  segment(1, 0, 50_000),
  segment(2, 130_000, 200_000),
  segment(3, 300_000, 400_000),
];

it('finds the earliest hole since the start', () => {
  expect(findHole([], options)).toBeUndefined();
  expect(findHole([old, first], options)).toBeUndefined(); // starts within a minute, the old one does not matter
  expect(findHole([old, first, second], options)).toMatchObject({ left: first, right: second });
  expect(findHole([old, second], options)).toMatchObject({ left: undefined, right: second });
});

it('lists every hole still to fill in one pass, as findHole finds them one after another', () => {
  const short = segment(4, 700_000, 800_000);
  const long = segment(5, 1_100_001, 1_200_000);
  const segments = [old, second, short, long];
  const ranked = { startTs: 100_000, rankedTs: 1_150_000 };
  const holes = findHoles(segments, ranked);
  expect(holes.map(({ left, right }) => [left?.id, right.id])).toEqual([
    [undefined, 3],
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
  const segments = [second, touching];
  expect(findHole(segments, { ...options, skipped: new Set([3]) })).toMatchObject({
    left: second,
    right: touching,
  });
  expect(findHole(segments, { ...options, skipped: new Set([3, 4]) })).toBeUndefined();
});

it('tries long holes before ranked series until 24 h after them are stored', () => {
  const later = segment(4, 800_000, 900_000);
  const last = segment(5, 1_300_000, 1_400_000);
  const fromLater = { startTs: 800_000, rankedTs: 810_000 };
  expect(findHole([later, last], fromLater)).toMatchObject({
    right: last,
    isShort: false,
    isLate: false,
  });
  const ranked = { ...fromLater, rankedTs: 1_310_000 };
  expect(findHole([later, last], ranked)).toMatchObject({
    right: last,
    isShort: false,
    isLate: true,
  });
  expect(findHole([later, segment(5, 1_300_000, 1_300_000 + DAY)], ranked)).toBeUndefined();
  // The last series before a hole becomes known 50 ms later, which can be after a very short hole.
  const near = segment(6, 200_030, 250_000);
  expect(findHole([first, near], { ...options, rankedTs: 200_050 })).toMatchObject({
    left: first,
    right: near,
  });
});

it('tries a short hole until 24 h after it are stored, but ranking need not wait for it', () => {
  const short = segment(4, 700_000, 800_000); // exactly 5 min after the second
  const long = segment(5, 1_100_001, 1_200_000);
  const fromSecond = { startTs: 300_000, rankedTs: null };
  const ranked = { ...fromSecond, rankedTs: 1_150_000 };
  expect(findHole([second, short, long], ranked)).toEqual({
    left: second,
    right: short,
    isShort: true,
    isLate: true,
  });
  expect(findHole([second, short, long], { ...fromSecond, skipped: new Set([4]) })).toMatchObject({
    isShort: false,
  });
  // 24 h after the short hole, 1 ms less and exactly
  const rankedLater = { ...fromSecond, rankedTs: 1_250_000 };
  const almost = segment(6, 1_200_000, 700_000 + DAY - 1);
  expect(findHole([second, short, long, almost], rankedLater)).toMatchObject({ right: short });
  const day = segment(6, 1_200_000, 700_000 + DAY);
  // The long hole before is late too: it is tried until 24 h after it are stored.
  expect(findHole([second, short, long, day], rankedLater)).toMatchObject({
    right: long,
    isLate: true,
  });
  const longDay = segment(5, 1_100_001, 1_100_001 + DAY);
  expect(findHole([second, short, longDay], rankedLater)).toBeUndefined();
  // A missing start of the history is never short.
  expect(findHole([segment(7, 160_001, 200_000)], options)).toMatchObject({ isShort: false });
});

it('counts a hole as short only when the holes of the 24 h up to its end add up to 5 min at most', () => {
  const segments = [
    segment(1, 0, 1000),
    segment(2, 181_000, 200_000), // 3 min
    segment(3, 380_000, DAY + 200_000), // 3 min more: 6 min in 24 h
    segment(4, DAY + 440_000, DAY + 500_000), // 4 min, the others are more than 24 h before its end
  ];
  expect(segments.map((_, i) => i > 0 && isShortHole(segments, i))).toEqual([
    false,
    true,
    false,
    true,
  ]);
});
