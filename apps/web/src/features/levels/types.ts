import type { LevelRow, SummaryRow } from '../../api';
import type { Period } from '../../lib';

/** What the levels of every market are counted over. */
export interface LevelQuery {
  period: Period;
  step: number;
  xBps: number;
  horizonMin: number;
}

/** One level of the shared price scale: the reference level and what the summary and each column have there. */
export interface GridRow {
  level: number;
  /** Reference price of the level. */
  price: number;
  summary: SummaryRow | undefined;
  cells: (LevelRow | undefined)[];
}

/** A level of one market, opened from the grid. */
export interface LevelChoice {
  market: number;
  /** The market's own level. */
  level: number;
  /** The same level on the reference scale when it was chosen. */
  aligned: number;
  /** What levels are counted in: they mean other prices with another step or reference market. */
  reference: number;
  step: number;
}
