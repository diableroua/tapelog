import { fetchJson } from '../fetchJson.ts';
import { RateLimiter } from '../RateLimiter.ts';
import type { SequentialTrade } from '../sequential/loadHole.ts';
import { parseTrade, type RawTrade } from './trades.ts';

const URL = 'https://www.okx.com/api/v5';
/** history-trades and instruments allow 20 requests per 2 s each, counted per IP. */
const INTERVAL_MS = 110;
const LIMIT = 100;
const PAGES = 8;
/** The limits count over 2 s. */
const PAUSE_MS = 2000;

interface Reply<T> {
  code: string;
  msg: string;
  data: T;
}

/**
 * Codes that a later attempt may not get, per the API docs: service unavailable, timeout, systems busy, system error,
 * and the rate limit. They can come with status 200.
 */
const BUSY = new Set(['50001', '50004', '50013', '50026']);
const RATE_LIMIT = '50011';

export class OkxRest {
  #limiter = new RateLimiter(INTERVAL_MS);

  /**
   * Up to 800 trades from an id on, oldest first. Ids are consecutive, so the pages are known in advance and are
   * asked for at once: one by one, the reply time would allow only a third of the rate limit.
   */
  async tradesFrom(instId: string, contract: number, fromId: number): Promise<SequentialTrade[]> {
    const starts = Array.from({ length: PAGES }, (_, i) => fromId + i * LIMIT);
    const pages = await Promise.all(starts.map((start) => this.#page(instId, contract, start)));
    // Pages past the newest trade repeat the newest ones.
    const byId = new Map(pages.flat().map((trade) => [trade.id, trade]));
    return [...byId.values()].filter((trade) => trade.id >= fromId).sort((a, b) => a.id - b.id);
  }

  /** With type=1, `after` returns the 100 trades below an id, newest first; past the newest trade, the newest ones. */
  async #page(instId: string, contract: number, fromId: number) {
    const query = { instId, type: 1, after: fromId + LIMIT, limit: LIMIT };
    const rows = await this.get<RawTrade[]>('market/history-trades', query);
    return rows.map((row) => parseTrade(row, contract));
  }

  /** The first trades at or after a time: the ones that follow the last trade before it. */
  async tradesSince(instId: string, contract: number, ts: number): Promise<SequentialTrade[]> {
    // With type=2, `after` returns the trades strictly before a time, newest first.
    const [last] = await this.get<RawTrade[]>('market/history-trades', {
      instId,
      type: 2,
      after: ts,
      limit: 1,
    });
    // The trades of an instrument are numbered from 1, so with none before the time its history starts after it.
    return this.tradesFrom(instId, contract, last ? Number(last.tradeId) + 1 : 1);
  }

  /** Throws at once on an error code other than a busy one: asking again would not change the answer. */
  async get<T>(path: string, params: Record<string, string | number>): Promise<T> {
    const query = new URLSearchParams(
      Object.entries(params).map(([key, value]) => [key, String(value)]),
    );
    const busyOf = (reply: Reply<T>) => {
      if (reply.code === RATE_LIMIT) return 'rate';
      return BUSY.has(reply.code) ? 'busy' : undefined;
    };
    const options = { name: 'OKX REST', limiter: this.#limiter, pauseMs: PAUSE_MS, busyOf };
    const { code, msg, data } = await fetchJson<Reply<T>>(
      `${URL}/${path}?${query}`,
      undefined,
      options,
    );
    if (code !== '0') throw new Error(`OKX REST ${code}: ${msg}`);
    return data;
  }
}
