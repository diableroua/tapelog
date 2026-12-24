import type { Interval } from '../../api';

/** The gaps the service found, cut to the period. */
export const gapsIn = (gaps: Interval[], from: number, to: number): Interval[] =>
	gaps.flatMap(({ fromTs, toTs }) => {
		const gap = { fromTs: Math.max(fromTs, from), toTs: Math.min(toTs, to) };
		return gap.fromTs < gap.toTs ? [gap] : [];
	});
