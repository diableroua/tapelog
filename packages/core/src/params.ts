/** Described in docs/spec.md. */
export const DEFAULTS = {
	gapMs: 50,
	windowMs: 24 * 3600_000,
	classBounds: [90, 99],
	labelMinSizeRank: 99,
	pushedMin: 80,
	absorbedMax: 20,
	revertShare: 0.5,
	revertMs: 60_000,
	confirmPct: 80,
	/** Markets further apart than this share of price do not quote the same unit of the coin, or one has bad data. */
	maxOffsetShare: 0.02,
	/** A data hole up to this long does not restart the warm-up of ranks and does not make levels incomplete. */
	shortHoleMs: 5 * 60_000,
};

export type Params = typeof DEFAULTS;

/** A price is not known when the first trade after a moment comes later than this. */
export const MAX_LAG_MS = 10_000;
