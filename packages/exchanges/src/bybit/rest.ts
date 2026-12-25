import type { Trade } from '@tapelog/core';
import { fetchJson } from '../fetchJson.ts';
import { RateLimiter } from '../RateLimiter.ts';
import type { RawInstrument, RawTicker } from './tickers.ts';
import { restTrades, type RawRestTrade } from './trades.ts';

const URL = 'https://api.bybit.com/v5/market';
/** Far below Bybit's limit per IP, and every connection makes only one request when it opens. */
const INTERVAL_MS = 100;

interface Answer<T> {
  retCode: number;
  retMsg: string;
  result: T;
}

/** Codes that a later attempt may not get, per the API docs: server timeout and server error. */
const BUSY = new Set([10000, 10016]);
/** Too many visits, and system level frequency protection. */
const RATE_LIMIT = new Set([10006, 10429]);
interface Page<T> {
  list: T[];
  nextPageCursor?: string;
}

/** Public market data of linear contracts. */
export class BybitRest {
  #limiter = new RateLimiter(INTERVAL_MS);

  /** The latest 1000 trades, oldest first. They reach back about 20 s for BTC, and their oldest ms may be cut. */
  async recentTrades(symbol: string, attempts?: number): Promise<Trade[]> {
    const { list } = await this.#get<Page<RawRestTrade>>(
      `recent-trade?category=linear&symbol=${encodeURIComponent(symbol)}&limit=1000`,
      attempts,
    );
    return restTrades(list);
  }

  /** Every linear contract, or the one of a symbol. */
  async instruments(symbol?: string): Promise<RawInstrument[]> {
    const query = `instruments-info?category=linear&limit=1000${symbol ? `&symbol=${encodeURIComponent(symbol)}` : ''}`;
    const instruments: RawInstrument[] = [];
    let cursor = '';
    do {
      // The cursor comes URL-encoded already, and empty after the last page.
      const page = await this.#get<Page<RawInstrument>>(
        cursor ? `${query}&cursor=${cursor}` : query,
      );
      instruments.push(...page.list);
      cursor = page.nextPageCursor ?? '';
    } while (cursor);
    return instruments;
  }

  async tickers(): Promise<RawTicker[]> {
    return (await this.#get<Page<RawTicker>>('tickers?category=linear')).list;
  }

  /** Throws at once on an error code other than a busy one: asking again would not change the answer. */
  async #get<T>(path: string, attempts?: number): Promise<T> {
    const busyOf = ({ retCode }: Answer<T>) => {
      if (RATE_LIMIT.has(retCode)) return 'rate';
      return BUSY.has(retCode) ? 'busy' : undefined;
    };
    const options = { name: 'Bybit REST', limiter: this.#limiter, attempts, busyOf };
    const { retCode, retMsg, result } = await fetchJson<Answer<T>>(
      `${URL}/${path}`,
      undefined,
      options,
    );
    if (retCode !== 0) throw new Error(`Bybit REST ${retCode} ${retMsg}`);
    return result;
  }
}
