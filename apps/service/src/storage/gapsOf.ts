import type { Interval } from '@tapelog/contracts';
import type { Segment } from './SegmentStore.ts';

/**
 * Parts of the period without stored data. While the market is live, time after its last stored trade is not a gap:
 * it may just be quiet. When it is not, as when its exchange is disconnected, that time is missing too.
 */
export function gapsOf(segments: Segment[], fromTs: number, toTs: number, isLive: boolean): Interval[] {
	const endTs = isLive ? Math.min(toTs, segments.at(-1)?.toTs ?? toTs) : toTs;
	const gaps: Interval[] = [];
	let reachedTs = fromTs;
	for (const segment of segments) {
		if (reachedTs >= endTs) break;
		if (segment.fromTs > reachedTs) gaps.push({ fromTs: reachedTs, toTs: Math.min(segment.fromTs, endTs) });
		reachedTs = Math.max(reachedTs, segment.toTs);
	}
	if (reachedTs < endTs) gaps.push({ fromTs: reachedTs, toTs: endTs });
	return gaps;
}
