/** Markets further apart than this share of price do not quote the same unit of the coin, or one has bad data. */
const MAX_OFFSET_SHARE = 0.02;

/** How a market's prices relate to the reference market's. null when they cannot be compared. */
export type Alignment = {
	/** Median of the market's close minus the reference close over common seconds. */
	offset: number | null;
	/** The offset in whole steps: the market's level minus the shift is the reference's level. */
	shift: number | null;
};

const ascending = (values: number[]) => values.toSorted((a, b) => a - b);

/** The middle value, or the mean of the two middle ones. null without values. */
export function median(values: number[]): number | null {
	if (values.length === 0) return null;
	const sorted = ascending(values);
	const middle = sorted.length >> 1;
	return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** Alignment from close differences in common seconds, with the step of the levels and a reference price. */
export function alignShift(diffs: number[], step: number, price: number): Alignment {
	const offset = median(diffs);
	if (offset === null || Math.abs(offset) > price * MAX_OFFSET_SHARE) return { offset, shift: null };
	// `+ 0` turns -0 from rounding a small negative offset into 0
	return { offset, shift: Math.round(offset / step) + 0 };
}

/** The nearest-rank percentile: the smallest volume with at least `pct`% of volumes at or below it. */
export function confirmThreshold(volumes: number[], pct: number): number | null {
	if (volumes.length === 0) return null;
	const rank = Math.max(Math.ceil((pct / 100) * volumes.length), 1);
	return ascending(volumes)[rank - 1]!;
}
