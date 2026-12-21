import type { RateLimiter } from './RateLimiter.ts';
import { retry } from './retry.ts';

const ATTEMPTS = 5;
const TIMEOUT_MS = 20_000;
/** How long the limiter holds requests back after a 429 that does not say for how long. */
const PAUSE_MS = 60_000;

type Options = {
	/** Whose requests these are, for errors. */
	name: string;
	limiter: RateLimiter;
	attempts?: number;
	pauseMs?: number;
};

/** The pause that a 429 asks for: retry-after is in seconds. */
const pauseOf = (response: Response, pauseMs: number) => {
	const seconds = Number(response.headers.get('retry-after') ?? Number.NaN);
	return Number.isFinite(seconds) ? seconds * 1000 : pauseMs;
};

/**
 * The JSON answer to a request, tried again after a network error, a timeout or an error status. Each attempt waits
 * its turn in the limiter, and a 429 holds back every request of the limiter. Binance answers 418 instead when an
 * IP keeps going after a 429. The answer's own error codes are the caller's to check.
 */
export async function fetchJson<T>(
	url: string,
	init: RequestInit | undefined,
	{ name, limiter, attempts = ATTEMPTS, pauseMs = PAUSE_MS }: Options,
): Promise<T> {
	return retry(attempts, async () => {
		await limiter.wait();
		const response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
		if (response.status === 429 || response.status === 418) limiter.pause(pauseOf(response, pauseMs));
		if (!response.ok) throw new Error(`${name} ${response.status}`);
		return (await response.json()) as T;
	});
}
