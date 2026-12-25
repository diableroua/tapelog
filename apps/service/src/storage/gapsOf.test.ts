import { expect, it } from 'vitest';
import { gapsOf } from './gapsOf.ts';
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
  [
    'holes in the period',
    stored,
    0,
    1000,
    [],
    far,
    [
      [0, 100],
      [200, 300],
    ],
  ],
  ['the period clips them', stored, 150, 350, [], far, [[200, 300]]],
  ['nothing stored', [], 0, 1000, [], far, [[0, 1000]]],
  ['nothing stored, ending now', [], 0, 1000, [], 600, [[0, 600]]],
  ['quiet after the last trade', stored, 300, 1000, [], far, []],
  [
    'a span without a connection',
    stored,
    0,
    1000,
    [[500, 520]],
    far,
    [
      [0, 100],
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
      [0, 100],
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
    [
      [0, 100],
      [200, 260],
    ],
  ],
  ['a span inside a gap adds nothing', [], 0, 1000, [[200, 300]], far, [[0, 1000]]],
  [
    'an open span ends now',
    stored,
    0,
    1000,
    [[600, 900]],
    700,
    [
      [0, 100],
      [200, 300],
      [600, 700],
    ],
  ],
  [
    'a span outside the period',
    stored,
    0,
    450,
    [[500, 600]],
    far,
    [
      [0, 100],
      [200, 300],
    ],
  ],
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
      [0, 100],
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
