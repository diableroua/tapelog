import { setTimeout as sleep } from 'node:timers/promises';
import { RateLimiter } from '../RateLimiter.ts';
import type { SequentialTrade } from '../sequential/loadHole.ts';
import { parseTrade, type RawTrade } from './trades.ts';

const URL = 'https://www.okx.com/api/v5';
/** history-trades and instruments allow 20 requests per 2 s each, counted per IP. */
const INTERVAL_MS = 110;
const LIMIT = 100;
const PAGES = 8;
const ATTEMPTS = 5;
const PAUSE_MS = 2000;

type Reply<T> = { code: string; msg: string; data: T };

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
		const [last] = await this.get<RawTrade[]>('market/history-trades', { instId, type: 2, after: ts, limit: 1 });
		// The trades of an instrument are numbered from 1, so with none before the time its history starts after it.
		return this.tradesFrom(instId, contract, last ? Number(last.tradeId) + 1 : 1);
	}

	async get<T>(path: string, params: Record<string, string | number>): Promise<T> {
		const query = new URLSearchParams(Object.entries(params).map(([key, value]) => [key, String(value)]));
		for (let attempt = 1; ; attempt++) {
			await this.#limiter.wait();
			try {
				const response = await fetch(`${URL}/${path}?${query}`, { signal: AbortSignal.timeout(20_000) });
				if (response.status === 429) this.#limiter.pause(PAUSE_MS);
				if (!response.ok) throw new Error(`OKX REST ${response.status}`);
				const { code, msg, data } = (await response.json()) as Reply<T>;
				if (code !== '0') throw new Error(`OKX REST ${code}: ${msg}`);
				return data;
			} catch (error) {
				if (attempt === ATTEMPTS) throw error;
				await sleep(1000 * 2 ** attempt);
			}
		}
	}
}
