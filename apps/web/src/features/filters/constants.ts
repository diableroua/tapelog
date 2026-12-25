import type { Filters } from './types';

export const RANGES_PCT = [0, 0.5, 1, 2, 5];
export const REACTIONS_BPS = [10, 20, 40, 80];
/** Offered when the step is larger than every size: the service never takes less than one step. */
export const ONE_STEP_BPS = 0;
/** A size that became smaller than the step is offered again once it is this much larger, so it does not flicker. */
export const REACTION_RETURN_SHARE = 0.01;
export const HORIZONS_MIN = [5, 15, 60];
/** Index of the step offered first: about 0.1% of price. */
export const DEFAULT_STEP_INDEX = 2;

/** Everything but the view, which depends on what is recorded. */
export const DEFAULT_FILTERS: Omit<Filters, 'view'> = {
  markets: {},
  period: { name: '24h' },
  rangePct: 0,
  xBps: 20,
  horizonMin: 60,
  followPrice: false,
  /** Labels are an optional tool the user turns on. */
  labels: false,
};
