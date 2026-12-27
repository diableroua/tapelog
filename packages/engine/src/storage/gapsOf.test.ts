import { expect, it } from 'vitest';
import { gapsOf, unrecordedIn } from './gapsOf.ts';
import type { Segment } from './SegmentStore.ts';

const segment = (fromTs: number, toTs: number): Segment => ({
  id: fromTs,
  firstId: fromTs,
  lastId: toTs,
  fromTs,
  toTs,
});
const stored = [segment(100, 200), segment(300, 400)];
const far = 10_000;

it.each([
  ['holes in the period', stored, 0, 1000, [], far, [[200, 300]]],
  ['the period clips them', stored, 150, 350, [], far, [[200, 300]]],
  ['nothing stored', [], 0, 1000, [[200, 300]], far, []],
  ['a period before the first segment', stored, 0, 90, [], far, []],
  ['a period inside a hole', stored, 220, 280, [], far, [[220, 280]]],
  ['quiet after the last trade', stored, 300, 1000, [], far, []],
  [
    'a span without a connection',
    stored,
    0,
    1000,
    [[500, 520]],
    far,
    [
      [200, 300],
      [500, 520],
    ],
  ],
  [
    'spans start at the last trade',
    stored,
    0,
    1000,
    [[0, 450]],
    far,
    [
      [200, 300],
      [400, 450],
    ],
  ],
  [
    'a span right after the last trade',
    [segment(100, 200)],
    0,
    1000,
    [[200, 260]],
    far,
    [[200, 260]],
  ],
  [
    'an open span ends now',
    stored,
    0,
    1000,
    [[600, 900]],
    700,
    [
      [200, 300],
      [600, 700],
    ],
  ],
  ['a span outside the period', stored, 0, 450, [[500, 600]], far, [[200, 300]]],
  [
    'touching spans merge',
    stored,
    0,
    1000,
    [
      [500, 600],
      [600, 650],
    ],
    far,
    [
      [200, 300],
      [500, 650],
    ],
  ],
] as const)('%s', (_, segments, fromTs, toTs, offline, nowTs, expected) => {
  const spans = offline.map(([from, to]) => ({ fromTs: from, toTs: to }));
  expect(gapsOf([...segments], fromTs, toTs, spans, nowTs)).toEqual(
    expected.map(([from, to]) => ({ fromTs: from, toTs: to })),
  );
});

it.each([
  ['the time before the first segment', stored, 0, 1000, far, [[0, 100]]],
  ['a period that ends before the first segment', stored, 0, 90, far, [[0, 90]]],
  ['a period that begins with the first segment', stored, 100, 1000, far, []],
  ['a period inside a hole', stored, 220, 280, far, []],
  ['nothing stored', [], 0, 1000, far, [[0, 1000]]],
  ['nothing stored, ending now', [], 0, 1000, 600, [[0, 600]]],
  ['a period that has not begun', [], 700, 1000, 600, []],
] as const)('unrecorded: %s', (_, segments, fromTs, toTs, nowTs, expected) => {
  expect(unrecordedIn([...segments], fromTs, toTs, nowTs)).toEqual(
    expected.map(([from, to]) => ({ fromTs: from, toTs: to })),
  );
});
