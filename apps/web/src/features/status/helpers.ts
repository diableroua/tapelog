import type { Interval } from '../../api';
import { time } from '../../lib';

const SHOWN_GAPS = 3;

/** The gaps the service found, cut to the period. */
export const gapsIn = (gaps: Interval[], from: number, to: number): Interval[] =>
  gaps.flatMap(({ fromTs, toTs }) => {
    const gap = { fromTs: Math.max(fromTs, from), toTs: Math.min(toTs, to) };
    return gap.fromTs < gap.toTs ? [gap] : [];
  });

/** The first gaps as time spans, and how many more there are. */
export function gapsText(gaps: Interval[]): string {
  const listed = gaps
    .slice(0, SHOWN_GAPS)
    .map((gap) => `${time(gap.fromTs, false)} – ${time(gap.toTs, false)}`);
  const more = gaps.length - SHOWN_GAPS;
  return listed.join(', ') + (more > 0 ? ` and ${more} more` : '');
}
