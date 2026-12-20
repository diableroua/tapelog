import type { Status } from '../../api';

/** A shorter pause is a quiet market or data still on its way. */
const MIN_GAP_MS = 10_000;

type Gap = { from: number; to: number };

/** Parts of the period that are not loaded. */
export function findGaps({ loaded, lastTs }: Pick<Status, 'loaded' | 'lastTs'>, from: number, to: number): Gap[] {
	const gaps: Gap[] = [];
	let reached = from;
	for (const { fromTs, toTs } of loaded) {
		if (toTs < reached) continue;
		if (fromTs > to) break;
		if (fromTs - reached > MIN_GAP_MS) gaps.push({ from: reached, to: fromTs });
		reached = toTs;
	}
	const end = Math.min(to, lastTs ?? to);
	if (end - reached > MIN_GAP_MS) gaps.push({ from: reached, to: end });
	return gaps;
}
