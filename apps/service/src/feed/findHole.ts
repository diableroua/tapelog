import { MINUTE } from '@tapelog/core';
import type { Segment } from '../storage/index.ts';

/** The first trade of a day comes a little after midnight. */
const START_TOLERANCE_MS = MINUTE;

/** `left` is undefined when the start of the history itself is missing. */
export type StoredHole = { left: Segment | undefined; right: Segment };

/** The earliest hole since startTs. */
export function findHole(segments: Segment[], startTs: number): StoredHole | undefined {
	const [first, second] = segments.filter((segment) => segment.toTs >= startTs);
	if (!first) return undefined;
	if (first.fromTs > startTs + START_TOLERANCE_MS) return { left: undefined, right: first };
	return second && { left: first, right: second };
}
