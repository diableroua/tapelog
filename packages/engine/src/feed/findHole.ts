import { DAY, DEFAULTS, HOUR, areShortHoles } from '@tapelog/core';
import type { Segment } from '../storage/index.ts';

/** A longer hole is permanent from the start. */
export const FILL_MAX_MS = HOUR;
/** A hole is tried until this long after its end, by the clock. Rank entries are kept longer than that. */
export const RETRY_FOR_MS = DAY;

export interface StoredHole {
  left: Segment;
  right: Segment;
}
/** `isLate`: series after the hole are ranked already, and their ranks stay when it is filled. */
export type FoundHole = StoredHole & { isShort: boolean; isLate: boolean };

/**
 * Whether the hole before segment `index` is short: together with the other holes in the 24 h that end where it
 * ends, at most shortHoleMs. Ranking goes on across it. There is no hole before the first segment.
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
  nowTs: number;
  /**
   * When the last ranked series became known. Holes before it are late: series after them have been ranked and
   * stored without their trades.
   */
  rankedTs: number | null;
  /** Holes to pass over, by the first trade after them: ids of segments change when holes are filled. */
  skipped?: Set<Segment['firstId']> | undefined;
}

/** The holes that still have to be filled, oldest first: of at most FILL_MAX_MS, until RETRY_FOR_MS after their end. */
export function findHoles(
  all: Segment[],
  { nowTs, rankedTs, skipped = new Set() }: Options,
): FoundHole[] {
  // The last series before a hole becomes known this much after its last trade, maybe already after the hole.
  const finalTs = (rankedTs ?? -Infinity) - DEFAULTS.gapMs;
  const holes: FoundHole[] = [];
  for (const [i, right] of all.entries()) {
    const left = all[i - 1];
    if (!left || skipped.has(right.firstId)) continue;
    if (right.fromTs - left.toTs > FILL_MAX_MS || nowTs - right.fromTs >= RETRY_FOR_MS) continue;
    holes.push({
      left,
      right,
      isShort: isShortHole(all, i),
      isLate: right.fromTs < finalTs,
    });
  }
  return holes;
}

/** The earliest of findHoles. */
export const findHole = (all: Segment[], options: Options): FoundHole | undefined =>
  findHoles(all, options)[0];
