export interface SeriesRow {
  market: number;
  knownTs: number;
  side: 1 | -1;
  startTs: number;
  priceBefore: number;
  lastPrice: number;
  usd: number;
  trades: number;
  effectBps: number;
  /** null until the past 24 h are loaded. */
  sizeRank: number | null;
  efficiency: number | null;
  label: 'pushed' | 'absorbed' | null;
  ret10: number | null;
  ret60: number | null;
  ret300: number | null;
  revertedTs: number | null;
}
