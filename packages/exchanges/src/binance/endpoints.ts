import type { MarketType } from '@tapelog/contracts';
import { DAY } from '@tapelog/core';

interface Endpoints {
  stream: string;
  /** Sends something every second, so silence means a lost connection even when the ticker does not trade. */
  heartbeat: string;
  rest: string;
  /** Time between REST requests that stays within the limit for aggTrades. */
  intervalMs: number;
  /** How far back REST finds trades. */
  restDepthMs: number;
  /** The id of the first trade of a ticker. */
  firstId: number;
  archive: string;
}

const ARCHIVE = 'https://data.binance.vision/data';

/** Checked against the live API on 2026-12-20, see docs/exchanges.md. */
export const ENDPOINTS: Record<MarketType, Endpoints> = {
  spot: {
    stream: 'wss://stream.binance.com:9443/stream',
    heartbeat: 'btcusdt@miniTicker',
    rest: 'https://api.binance.com/api/v3',
    intervalMs: 100, // weight 4 of 6000 per minute
    restDepthMs: 700 * DAY, // about 2 years: older trades are gone
    firstId: 0,
    archive: `${ARCHIVE}/spot/daily/aggTrades`,
  },
  usdm: {
    stream: 'wss://fstream.binance.com/market/stream',
    heartbeat: 'btcusdt@markPrice@1s',
    rest: 'https://fapi.binance.com/fapi/v1',
    intervalMs: 600, // weight 20 of 2400 per minute
    restDepthMs: 2 * DAY,
    firstId: 1,
    archive: `${ARCHIVE}/futures/um/daily/aggTrades`,
  },
  coinm: {
    stream: 'wss://dstream.binance.com/market/stream',
    heartbeat: 'btcusd_perp@markPrice@1s',
    rest: 'https://dapi.binance.com/dapi/v1',
    intervalMs: 600, // weight 20 of 2400 per minute
    restDepthMs: 2 * DAY,
    firstId: 1,
    archive: `${ARCHIVE}/futures/cm/daily/aggTrades`,
  },
};
