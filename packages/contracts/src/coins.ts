/** The coins recorded by their turnover on Binance. GET /api/coins */
export interface CoinsView {
  /**
   * The most traded first. The turnover is that of the last check that read Binance: null before the first one after a start,
   * and when that check did not learn it whole.
   */
  coins: { base: string; volumeUsd: number | null }[];
  /** When the last check in which nothing failed began, null when there was none since the start of the service. */
  checkedTs: number | null;
  /** What failed in the last check, each naming its exchange. Empty when all succeeded. */
  errors: string[];
}
