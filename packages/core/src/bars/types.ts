/** One second of prices, ts is its start. Seconds without trades have no bar. */
export interface Bar {
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
}
/** Volume of one minute at one base level, split by aggressor. */
export interface Cell {
  minute: number;
  level: number;
  buyUsd: number;
  sellUsd: number;
  trades: number;
}
