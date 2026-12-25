import type { RateLimiter } from './RateLimiter.ts';
import { retry } from './retry.ts';

const ATTEMPTS = 5;
const TIMEOUT_MS = 20_000;
/** How long the limiter holds requests back after a 429 that does not say for how long. */
const PAUSE_MS = 60_000;
/** How long the limiter holds requests back after an answer that the server is busy. */
const BUSY_PAUSE_MS = 2000;

interface Options<T> {
  /** Whose requests these are, for errors. */
  name: string;
  limiter: RateLimiter;
  attempts?: number;
  pauseMs?: number;
  /**
   * Tells an answer that says the rate is exceeded or the server is busy, as some exchanges do with status 200:
   * `rate` holds requests back like a 429, `busy` for only 2 s. undefined for any other answer.
   */
  busyOf?: (answer: T) => 'rate' | 'busy' | undefined;
}

/** The pause that a 429 asks for: retry-after is in seconds. */
const pauseOf = (response: Response, pauseMs: number) => {
  const seconds = Number(response.headers.get('retry-after') ?? Number.NaN);
  return Number.isFinite(seconds) ? seconds * 1000 : pauseMs;
};

/**
 * The JSON answer to a request, tried again after a network error, a timeout or an error status. Each attempt waits
 * its turn in the limiter, and a 429 holds back every request of the limiter. Binance answers 418 instead when an
 * IP keeps going after a 429. A busy answer is tried again too. Other error codes of the answer are the caller's to check.
 */
export async function fetchJson<T>(
  url: string,
  init: RequestInit | undefined,
  { name, limiter, attempts = ATTEMPTS, pauseMs = PAUSE_MS, busyOf }: Options<T>,
): Promise<T> {
  return retry(attempts, async () => {
    await limiter.wait();
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.status === 429 || response.status === 418)
      limiter.pause(pauseOf(response, pauseMs));
    if (!response.ok) throw new Error(`${name} ${response.status}`);
    const answer = (await response.json()) as T;
    const busy = busyOf?.(answer);
    if (!busy) return answer;
    limiter.pause(busy === 'rate' ? pauseMs : BUSY_PAUSE_MS);
    throw new Error(`${name} busy: ${JSON.stringify(answer).slice(0, 200)}`);
  });
}
