import { RateLimiter } from '../RateLimiter.ts';

const URL = 'https://api.hyperliquid.xyz/info';
/** Info requests weigh 20 of 1200 per minute and IP (per the docs), recentTrades a little more. */
const INTERVAL_MS = 1200;

/** The REST endpoint of public data: every request is a POST with its type in the body. */
export class HyperliquidInfo {
	#limiter = new RateLimiter(INTERVAL_MS);

	async post<T>(body: { type: string; coin?: string }): Promise<T> {
		await this.#limiter.wait();
		const response = await fetch(URL, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(20_000),
		});
		if (!response.ok) throw new Error(`Hyperliquid REST ${response.status}`);
		return (await response.json()) as T;
	}
}
