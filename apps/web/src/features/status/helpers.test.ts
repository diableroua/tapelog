import { expect, it } from 'vitest';
import type { Status } from '../../api';
import { gapsIn, gapsText, statusNotes } from './helpers';

const gaps = [
  { fromTs: 100_000, toTs: 200_000 },
  { fromTs: 300_000, toTs: 300_500 },
];

it('cuts the gaps of the service to the period, short ones included', () => {
  expect(gapsIn(gaps, 0, 500_000)).toEqual(gaps);
  expect(gapsIn(gaps, 150_000, 300_200)).toEqual([
    { fromTs: 150_000, toTs: 200_000 },
    { fromTs: 300_000, toTs: 300_200 },
  ]);
  expect(gapsIn(gaps, 200_000, 300_000)).toEqual([]);
  expect(gapsIn([], 0, 1)).toEqual([]);
});

it('lists the first three gaps and counts the rest', () => {
  const many = Array.from({ length: 5 }, (_, i) => ({
    fromTs: i * 60_000,
    toTs: i * 60_000 + 1000,
  }));
  expect(gapsText(many.slice(0, 1)).split(', ')).toHaveLength(1);
  expect(gapsText(many).endsWith(' and 2 more')).toBe(true);
  expect(gapsText(many).split(', ')).toHaveLength(3);
  expect(gapsText([])).toBe('');
});

it('tells the start of the data from a gap, and only a gap is a warning', () => {
  const at = (minute: number) => new Date(2025, 11, 27, 14, minute).getTime();
  const status: Status = {
    market: 0,
    connected: true,
    lastTs: at(30),
    price: 100,
    loadingTs: null,
    error: null,
    dataFromTs: at(5),
    gaps: [],
  };
  const notes = (change: Partial<Status>, from = at(0)) =>
    statusNotes({ ...status, ...change }, from, at(59));
  expect(notes({})).toEqual([{ text: 'Data from 27.12 14:05' }]);
  expect(notes({}, at(5))).toEqual([]); // the whole period is recorded
  expect(notes({ lastTs: null, dataFromTs: null })).toEqual([
    { text: 'Waiting for the first trade' },
  ]);
  expect(notes({ connected: false, lastTs: null, dataFromTs: null })).toEqual([]);
  expect(notes({ loadingTs: at(10) }, at(5))).toEqual([{ text: 'Filling a gap: 27.12 14:10' }]);
  const gap = { fromTs: at(10), toTs: at(20) };
  expect(notes({ gaps: [gap], error: 'Cannot fill a gap: 503' })).toEqual([
    { text: 'Data from 27.12 14:05' },
    { text: 'Missing in this period: 27.12 14:10 – 27.12 14:20', tone: 'warn' },
    { text: 'Cannot fill a gap: 503. Retrying', tone: 'error' },
  ]);
});
