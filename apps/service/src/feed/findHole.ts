import { DEFAULTS, MINUTE, areShortHoles } from '@tapelog/core';
import type { Segment } from '../storage/index.ts';

/** The first trade of a day comes a little after midnight. */
const START_TOLERANCE_MS = MINUTE;
/** A short hole is tried again until this much data after it is stored. Rank entries are kept longer than that. */
export const SHORT_RETRY_MS = DEFAULTS.windowMs;

/** `left` is undefined when the start of the history itself is missing. */
export interface StoredHole {
  left: Segment | undefined;
  right: Segment;
}
/** `isLate`: series after the hole are ranked already, so it is filled only until 24 h after it are stored. */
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

interface Options {
  startTs: number;
  /**
   * When the last ranked series became known. Holes before it are late: series after them have been ranked and
   * stored without their trades. Those ranks stay; a late hole is still filled until 24 h after it are stored.
   */
  rankedTs: number | null;
  /** Holes to pass over, by the first trade after them: ids of segments change when holes are filled. */
  skipped?: Set<Segment['firstId']> | undefined;
}

/**
 * The holes since startTs that still have to be filled, oldest first. A short or late hole is tried until 24 h after
 * it are stored: rank entries of the 24 h before it are kept longer. A long hole becomes late by being given up,
 * which needs 24 h stored after it, so a given-up hole is never tried again. Only a long hole cut inside data
 * already ranked is late and still tried.
 */
export function findHoles(
  all: Segment[],
  { startTs, rankedTs, skipped = new Set() }: Options,
): FoundHole[] {
  // The last series before a hole becomes known this much after its last trade, maybe already after the hole.
  const finalTs = (rankedTs ?? -Infinity) - DEFAULTS.gapMs;
  const lastTs = all.at(-1)?.toTs ?? -Infinity;
  const holes: FoundHole[] = [];
  for (const [i, right] of all.entries()) {
    if (right.toTs < startTs || skipped.has(right.firstId)) continue;
    const before = all[i - 1];
    const left = before && before.toTs >= startTs ? before : undefined;
    if (!left && right.fromTs <= startTs + START_TOLERANCE_MS) continue;
    const isShort = left !== undefined && isShortHole(all, i);
    const isLate = right.fromTs < finalTs;
    if ((isShort || isLate) && lastTs - right.fromTs >= SHORT_RETRY_MS) continue;
    holes.push({ left, right, isShort, isLate });
  }
  return holes;
}

/** The earliest of findHoles. */
export const findHole = (all: Segment[], options: Options): FoundHole | undefined =>
  findHoles(all, options)[0];
