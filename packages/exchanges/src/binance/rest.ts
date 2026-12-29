import type { Instrument } from '@tapelog/contracts';
import { fetchJson } from '../fetchJson.ts';
import { RateLimiter } from '../RateLimiter.ts';
import type { SequentialTrade } from '../sequential/loadHole.ts';

const LIMIT = 1000;

export interface RawTrade {
  a: number;
  p: string;
  q: string;
  T: number;
  m: boolean;
}

/** m: the buyer was the maker, so the aggressor sold. */
export function parseTrade({ a, p, q, T, m }: RawTrade): SequentialTrade {
  return { id: a, ts: T, price: Number(p), qty: Number(q), side: m ? -1 : 1 };
}

export class BinanceRest {
  #url: string;

  #limiter: RateLimiter;

  constructor(url: string, intervalMs: number) {
    this.#url = url;
    this.#limiter = new RateLimiter(intervalMs);
  }

  /** Up to 1000 trades starting from an id. */
  async tradesFrom({ symbol }: Instrument, fromId: number) {
    const params = { symbol, limit: String(LIMIT), fromId: String(fromId) };
    const rows = await this.get<RawTrade[]>(`aggTrades?${new URLSearchParams(params)}`);
    return rows.map(parseTrade);
  }

  /** Binance answers an error with an error status, so the answer has no error code to check. */
  get<T>(path: string): Promise<T> {
    return fetchJson<T>(`${this.#url}/${path}`, undefined, {
      name: 'Binance REST',
      limiter: this.#limiter,
    });
  }
}
