import { DEFAULTS, MINUTE } from '@tapelog/core';
import type { Segment } from '../storage/index.ts';

/** The first trade of a day comes a little after midnight. */
const START_TOLERANCE_MS = MINUTE;

/** `left` is undefined when the start of the history itself is missing. */
export type StoredHole = { left: Segment | undefined; right: Segment };

type Options = {
	startTs: number;
	/**
	 * When the last ranked series became known. Holes before it are permanent: series after them have been ranked
	 * and stored as if the holes could not be filled, so filling them would make the ranks wrong.
	 */
	rankedTs: number | null;
	/** Holes to pass over, by the first trade after them: ids of segments change when holes are filled. */
	skipped?: Set<Segment['firstId']> | undefined;
};

/** The earliest hole since startTs that still has to be filled. */
export function findHole(all: Segment[], { startTs, rankedTs, skipped = new Set() }: Options): StoredHole | undefined {
	const segments = all.filter((segment) => segment.toTs >= startTs);
	// The last series before a hole becomes known this much after its last trade, maybe already after the hole.
	const finalTs = (rankedTs ?? -Infinity) - DEFAULTS.gapMs;
	for (const [i, right] of segments.entries()) {
		if (right.fromTs < finalTs || skipped.has(right.firstId)) continue;
		const left = segments[i - 1];
		if (left || right.fromTs > startTs + START_TOLERANCE_MS) return { left, right };
	}
	return undefined;
}
