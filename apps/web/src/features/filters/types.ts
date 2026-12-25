import type { MarketType } from '../../api';
import type { Period } from '../../lib';

/** What the screen shows: one coin of one market type, a column per exchange. */
export interface View {
  type: MarketType;
  /** Market.base of the coin, empty until one is chosen or recorded. */
  base: string;
  /** Exchanges whose columns are hidden. */
  hidden: string[];
  /** The ticker shown where an exchange records several of the coin, by `exchange:type:base`. */
  chosen: Record<string, number>;
}

/** Filters remembered for each market. Saved values may be invalid: read them with the helpers. */
export interface MarketFilters {
  /** Level step in USD, remembered for the market shown first. */
  step?: number;
  /** 0 means no limit besides the one of the tape itself. */
  minUsd?: number;
}

export interface Filters {
  view: View;
  markets: Record<number, MarketFilters>;
  period: Period;
  /** Levels shown on each side of the current price, percent. 0 shows all. */
  rangePct: number;
  /** Remembered size of a level reaction, see useReaction for the one in use, and the time given to it. */
  xBps: number;
  horizonMin: number;
  /** The levels scroll by themselves to keep the line of the price in view. */
  followPrice: boolean;
  /** Labels are an optional tool, turned on separately. */
  labels: boolean;
}
