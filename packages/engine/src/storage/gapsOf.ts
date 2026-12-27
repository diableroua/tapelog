import type { Interval } from '@tapelog/contracts';
import type { Segment } from './SegmentStore.ts';

/**
 * Parts of the period without stored data, up to now, after the first stored trade: the time before it is not a gap,
 * see unrecordedIn. After the last stored trade the market may just be quiet: only the spans without a connection
 * (`offline`, in time order) are missing there.
 */
export function gapsOf(
  segments: Segment[],
  fromTs: number,
  toTs: number,
  offline: Interval[],
  nowTs: number,
): Interval[] {
  const [first] = segments;
  const last = segments.at(-1);
  if (!first || !last) return [];
  const endTs = Math.min(toTs, nowTs);
  const storedEndTs = Math.min(endTs, last.toTs);
  const gaps: Interval[] = [];
  let reachedTs = Math.max(fromTs, first.fromTs);
  for (const segment of segments) {
    if (reachedTs >= storedEndTs) break;
    if (segment.fromTs > reachedTs)
      gaps.push({ fromTs: reachedTs, toTs: Math.min(segment.fromTs, storedEndTs) });
    reachedTs = Math.max(reachedTs, segment.toTs);
  }
  for (const span of offline) {
    const gap = {
      fromTs: Math.max(span.fromTs, fromTs, last.toTs),
      toTs: Math.min(span.toTs, endTs),
    };
    if (gap.fromTs >= gap.toTs) continue;
    const before = gaps.at(-1);
    if (before && before.toTs >= gap.fromTs) before.toTs = Math.max(before.toTs, gap.toTs);
    else gaps.push(gap);
  }
  return gaps;
}

/** The part of the period, up to now, before the first stored trade: all of it when nothing is stored. */
export function unrecordedIn(
  segments: Segment[],
  fromTs: number,
  toTs: number,
  nowTs: number,
): Interval[] {
  const endTs = Math.min(toTs, nowTs, segments[0]?.fromTs ?? Infinity);
  return fromTs < endTs ? [{ fromTs, toTs: endTs }] : [];
}
