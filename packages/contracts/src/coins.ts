/** The coins recorded by their turnover on Binance. GET /api/coins */
export interface CoinsView {
  /** The most traded first. The turnover is that of the last successful check, null before the first one after a start. */
  coins: { base: string; volumeUsd: number | null }[];
  /** When the coins were last checked with success, null when not known. */
  checkedTs: number | null;
  /** What failed in the last check, each naming its exchange. Empty when all succeeded. */
  errors: string[];
}
