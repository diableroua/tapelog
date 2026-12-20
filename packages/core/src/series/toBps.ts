import type { Side } from './types.ts';

/** Move from one price to another in the direction of side, in hundredths of a percent. */
export const toBps = (from: number, to: number, side: Side) => (to / from - 1) * 10_000 * side;
