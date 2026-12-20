import { setTimeout as sleep } from 'node:timers/promises';
import { RateLimiter } from '../RateLimiter.ts';
import type { BinanceTrade } from './types.ts';

const URL = 'https://fapi.binance.com/fapi/v1/aggTrades';
const LIMIT = 1000;
/** Weight 20 per request: 100 requests use 2000 of the 2400 allowed per minute. */
const INTERVAL_MS = 600;
const ATTEMPTS = 5;
const DEFAULT_PAUSE_SEC = 60;

export type RawTrade = { a: number; p: string; q: string; T: number; m: boolean };

/** m: the buyer was the maker, so the aggressor sold. */
export const parseTrade = ({ a, p, q, T, m }: RawTrade): BinanceTrade => ({
	id: a,
	ts: T,
	price: Number(p),
	qty: Number(q),
	side: m ? -1 : 1,
});

export class BinanceRest {
	#limiter = new RateLimiter(INTERVAL_MS);

	/** Up to 1000 trades starting from an id. */
	async tradesFrom(symbol: string, id: number): Promise<BinanceTrade[]> {
		for (let attempt = 1; ; attempt++) {
			await this.#limiter.wait();
			try {
				const response = await fetch(`${URL}?symbol=${symbol}&fromId=${id}&limit=${LIMIT}`, {
					signal: AbortSignal.timeout(20_000),
				});
				if (response.status === 429 || response.status === 418) {
					this.#limiter.pause(1000 * Number(response.headers.get('retry-after') ?? DEFAULT_PAUSE_SEC));
				}
				if (!response.ok) throw new Error(`Binance REST ${response.status}`);
				return ((await response.json()) as RawTrade[]).map(parseTrade);
			} catch (error) {
				if (attempt === ATTEMPTS) throw error;
				await sleep(1000 * 2 ** attempt);
			}
		}
	}
}
