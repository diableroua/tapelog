import type { Interval } from '@tapelog/contracts';
import type { Segment } from './SegmentStore.ts';

/**
 * Parts of the period without stored data, up to now. After the last stored trade the market may just be quiet:
 * only the spans without a connection (`offline`, in time order) are missing there.
 */
export function gapsOf(
  segments: Segment[],
  fromTs: number,
  toTs: number,
  offline: Interval[],
  nowTs: number,
): Interval[] {
  const endTs = Math.min(toTs, nowTs);
  const lastTs = segments.at(-1)?.toTs;
  const storedEndTs = Math.min(endTs, lastTs ?? endTs);
  const gaps: Interval[] = [];
  let reachedTs = fromTs;
  for (const segment of segments) {
    if (reachedTs >= storedEndTs) break;
    if (segment.fromTs > reachedTs)
      gaps.push({ fromTs: reachedTs, toTs: Math.min(segment.fromTs, storedEndTs) });
    reachedTs = Math.max(reachedTs, segment.toTs);
  }
  if (reachedTs < storedEndTs) gaps.push({ fromTs: reachedTs, toTs: storedEndTs });
  for (const span of offline) {
    const gap = {
      fromTs: Math.max(span.fromTs, fromTs, lastTs ?? -Infinity),
      toTs: Math.min(span.toTs, endTs),
    };
    if (gap.fromTs >= gap.toTs) continue;
    const last = gaps.at(-1);
    if (last && last.toTs >= gap.fromTs) last.toTs = Math.max(last.toTs, gap.toTs);
    else gaps.push(gap);
  }
  return gaps;
}
