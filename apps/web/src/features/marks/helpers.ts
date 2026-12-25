import type { Mark } from '../../api';

/** Mean move after fees over marks whose horizon has passed. */
export function meanAfterFees(marks: Pick<Mark, 'moves'>[], horizon: number, feesBps: number) {
  const moves = marks.map((mark) => mark.moves[horizon] ?? null).filter((move) => move !== null);
  const mean = moves.length
    ? moves.reduce((sum, move) => sum + move, 0) / moves.length - feesBps
    : null;
  return { mean, count: moves.length };
}
