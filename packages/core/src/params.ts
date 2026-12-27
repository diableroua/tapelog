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
  /** Missing data up to this long in total does not restart the warm-up of ranks or make levels incomplete. */
  shortHoleMs: 5 * 60_000,
};

export type Params = typeof DEFAULTS;

/**
 * Whether holes in data are short together: their total length is at most shortHoleMs. For a hole, the holes of
 * the 24 h that end where it ends; for levels, the gaps in the period.
 */
export const areShortHoles = (holes: { fromTs: number; toTs: number }[]): boolean =>
  holes.reduce((sum, { fromTs, toTs }) => sum + toTs - fromTs, 0) <= DEFAULTS.shortHoleMs;

/** A price is not known when the first trade after a moment comes later than this. */
export const MAX_LAG_MS = 10_000;

/** Fees of following a mark, entry and exit together. */
export const MARK_FEES_BPS = 10;
