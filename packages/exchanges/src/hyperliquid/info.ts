import { fetchJson } from '../fetchJson.ts';
import { RateLimiter } from '../RateLimiter.ts';

const URL = 'https://api.hyperliquid.xyz/info';
/** Info requests weigh 20 of 1200 per minute and IP (per the docs), recentTrades a little more. */
const INTERVAL_MS = 1200;

/** The REST endpoint of public data: every request is a POST with its type in the body. */
export class HyperliquidInfo {
  #limiter = new RateLimiter(INTERVAL_MS);

  /** The answer has no envelope: an error comes as an error status. */
  post<T>(body: { type: string; coin?: string }): Promise<T> {
    const init = {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    };
    return fetchJson<T>(URL, init, { name: 'Hyperliquid REST', limiter: this.#limiter });
  }
}
