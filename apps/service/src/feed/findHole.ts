import { DEFAULTS, MINUTE } from '@tapelog/core';
import type { Segment } from '../storage/index.ts';

/** The first trade of a day comes a little after midnight. */
const START_TOLERANCE_MS = MINUTE;
/** A short hole is tried again until this much data after it is stored. Rank entries are kept twice as long. */
const SHORT_RETRY_MS = DEFAULTS.windowMs;

/** `left` is undefined when the start of the history itself is missing. */
export type StoredHole = { left: Segment | undefined; right: Segment };

/** Ranking continues across a short hole. A missing start of the history is never short. */
export const isShortHole = (left: Segment | undefined, right: Segment): boolean =>
	left !== undefined && right.fromTs - left.toTs <= DEFAULTS.shortHoleMs;

type Options = {
	startTs: number;
	/**
	 * When the last ranked series became known. Long holes before it are permanent: series after them have been
	 * ranked and stored as if the holes could not be filled, so filling them would make the ranks wrong.
	 */
	rankedTs: number | null;
	/** Holes to pass over, by the first trade after them: ids of segments change when holes are filled. */
	skipped?: Set<Segment['firstId']> | undefined;
	/** Only holes that keep ranking waiting. */
	isLongOnly?: boolean;
};

/**
 * The earliest hole since startTs that still has to be filled. Ranking does not wait for a short hole, and it is
 * tried until 24 h after it are stored: rank entries of the 24 h before it are kept that long. Filled late, its
 * series are ranked against the 24 h before them, and the ranks after it stay as they were known.
 */
export function findHole(
	all: Segment[],
	{ startTs, rankedTs, skipped = new Set(), isLongOnly = false }: Options,
): StoredHole | undefined {
	const segments = all.filter((segment) => segment.toTs >= startTs);
	// The last series before a hole becomes known this much after its last trade, maybe already after the hole.
	const finalTs = (rankedTs ?? -Infinity) - DEFAULTS.gapMs;
	const lastTs = all.at(-1)?.toTs ?? -Infinity;
	for (const [i, right] of segments.entries()) {
		if (skipped.has(right.firstId)) continue;
		const left = segments[i - 1];
		if (!left && right.fromTs <= startTs + START_TOLERANCE_MS) continue;
		const isDone = isShortHole(left, right)
			? isLongOnly || lastTs - right.fromTs >= SHORT_RETRY_MS
			: right.fromTs < finalTs;
		if (!isDone) return { left, right };
	}
	return undefined;
}
