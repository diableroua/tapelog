import { DEFAULTS, MINUTE, areShortHoles } from '@tapelog/core';
import type { Segment } from '../storage/index.ts';

/** The first trade of a day comes a little after midnight. */
const START_TOLERANCE_MS = MINUTE;
/** A short hole is tried again until this much data after it is stored. Rank entries are kept longer than that. */
export const SHORT_RETRY_MS = DEFAULTS.windowMs;

/** `left` is undefined when the start of the history itself is missing. */
export type StoredHole = { left: Segment | undefined; right: Segment };
/** `isLate`: series after the hole are ranked already, so only a short one is still filled. */
export type FoundHole = StoredHole & { isShort: boolean; isLate: boolean };

/**
 * Whether the hole before segment `index` is short: together with the other holes in the 24 h that end where it
 * ends, at most shortHoleMs. Ranking goes on across it. A missing start of the history is never short.
 */
export function isShortHole(segments: Segment[], index: number): boolean {
	const endTs = segments[index]!.fromTs;
	const fromTs = endTs - DEFAULTS.windowMs;
	const holes = [];
	for (let i = index; i > 0 && segments[i]!.fromTs > fromTs; i--) {
		holes.push({ fromTs: Math.max(fromTs, segments[i - 1]!.toTs), toTs: segments[i]!.fromTs });
	}
	return index > 0 && areShortHoles(holes);
}

type Options = {
	startTs: number;
	/**
	 * When the last ranked series became known. Long holes before it are permanent: series after them have been
	 * ranked and stored as if the holes could not be filled, so filling them would make the ranks wrong.
	 */
	rankedTs: number | null;
	/** Holes to pass over, by the first trade after them: ids of segments change when holes are filled. */
	skipped?: Set<Segment['firstId']> | undefined;
	/** Only holes before series that wait for ranks. */
	isPendingOnly?: boolean;
	/** Only holes that are not short. */
	isLongOnly?: boolean;
	/** Only short holes. */
	isShortOnly?: boolean;
};

/**
 * The earliest hole since startTs that still has to be filled. A short hole is tried until 24 h after it are
 * stored, even when series after it are ranked already: rank entries of the 24 h before it are kept longer.
 */
export function findHole(
	all: Segment[],
	{ startTs, rankedTs, skipped = new Set(), isPendingOnly = false, isLongOnly = false, isShortOnly = false }: Options,
): FoundHole | undefined {
	// The last series before a hole becomes known this much after its last trade, maybe already after the hole.
	const finalTs = (rankedTs ?? -Infinity) - DEFAULTS.gapMs;
	const lastTs = all.at(-1)?.toTs ?? -Infinity;
	for (const [i, right] of all.entries()) {
		if (right.toTs < startTs || skipped.has(right.firstId)) continue;
		const before = all[i - 1];
		const left = before && before.toTs >= startTs ? before : undefined;
		if (!left && right.fromTs <= startTs + START_TOLERANCE_MS) continue;
		const isShort = left !== undefined && isShortHole(all, i);
		const isLate = right.fromTs < finalTs;
		if (isShort ? isLongOnly || lastTs - right.fromTs >= SHORT_RETRY_MS : isLate) continue;
		if ((isLate && isPendingOnly) || (isShortOnly && !isShort)) continue;
		return { left, right, isShort, isLate };
	}
	return undefined;
}
