import { expect, it } from 'vitest';
import { isoDay, isoTime } from './time.ts';

it('formats UTC days and times', () => {
  expect(isoDay(1797724801010)).toBe('2026-12-20');
  expect(isoTime(1797724801010)).toBe('2026-12-20T00:00:01.010Z');
});
