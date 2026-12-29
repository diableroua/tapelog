/** USD-M. Checked against the live API on 2026-12-20, see docs/exchanges.md. */
export const ENDPOINTS = {
  stream: 'wss://fstream.binance.com/market/stream',
  /** Sends something every second, so silence means a lost connection even when the ticker does not trade. */
  heartbeat: 'btcusdt@markPrice@1s',
  rest: 'https://fapi.binance.com/fapi/v1',
  /** Time between REST requests that stays within the limit for aggTrades: weight 20 of 2400 per minute. */
  intervalMs: 600,
  archive: 'https://data.binance.vision/data/futures/um/daily/aggTrades',
};
