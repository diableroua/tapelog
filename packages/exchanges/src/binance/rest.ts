import { setTimeout as sleep } from 'node:timers/promises';
import type { Instrument } from '@tapelog/contracts';
import { RateLimiter } from '../RateLimiter.ts';
import type { SequentialTrade } from '../sequential/loadHole.ts';
import { toCoins } from './types.ts';

const LIMIT = 1000;
const ATTEMPTS = 5;
const DEFAULT_PAUSE_SEC = 60;

export type RawTrade = { a: number; p: string; q: string; T: number; m: boolean };

/** m: the buyer was the maker, so the aggressor sold. */
export function parseTrade({ a, p, q, T, m }: RawTrade, contractUsd: number | null): SequentialTrade {
	const price = Number(p);
	return { id: a, ts: T, price, qty: toCoins(Number(q), price, contractUsd), side: m ? -1 : 1 };
}

export class BinanceRest {
	#url: string;
	#limiter: RateLimiter;

	constructor(url: string, intervalMs: number) {
		this.#url = url;
		this.#limiter = new RateLimiter(intervalMs);
	}

	/** Up to 1000 trades starting from an id or a time. */
	async trades({ symbol, contractSize }: Instrument, from: { fromId: number } | { startTime: number }) {
		const params = Object.entries({ symbol, limit: LIMIT, ...from }).map(([key, value]) => [key, String(value)]);
		const rows = await this.get<RawTrade[]>(`aggTrades?${new URLSearchParams(params)}`);
		return rows.map((row) => parseTrade(row, contractSize));
	}

	async get<T>(path: string): Promise<T> {
		for (let attempt = 1; ; attempt++) {
			await this.#limiter.wait();
			try {
				const response = await fetch(`${this.#url}/${path}`, { signal: AbortSignal.timeout(20_000) });
				if (response.status === 429 || response.status === 418) {
					this.#limiter.pause(1000 * Number(response.headers.get('retry-after') ?? DEFAULT_PAUSE_SEC));
				}
				if (!response.ok) throw new Error(`Binance REST ${response.status}`);
				return (await response.json()) as T;
			} catch (error) {
				if (attempt === ATTEMPTS) throw error;
				await sleep(1000 * 2 ** attempt);
			}
		}
	}
}
