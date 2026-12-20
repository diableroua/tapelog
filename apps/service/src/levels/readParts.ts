import { SECOND, type Bar } from '@tapelog/core';
import type { Storage } from '../storage/index.ts';

/** Bars of the period, split where data is missing. */
export function readParts(
	{ bars, segments }: Pick<Storage, 'bars' | 'segments'>,
	market: number,
	fromTs: number,
	toTs: number,
): Bar[][] {
	let nextTs = fromTs;
	return segments.list(market).map((segment) => {
		const start = Math.max(nextTs, segment.fromTs - (segment.fromTs % SECOND));
		const end = Math.min(toTs, segment.toTs + 1);
		nextTs = Math.max(nextTs, end);
		return start < end ? bars.range(market, start, end) : [];
	});
}
