import type { Market, SeriesRow, Status } from '@tapelog/contracts';
import { DAY, HOUR, dayStart, type Trade } from '@tapelog/core';
import type { Exchange } from '@tapelog/exchanges';
import type { Storage } from '../storage/index.ts';
import { findHole } from './findHole.ts';
import { HistoryLoader } from './HistoryLoader.ts';
import { Ingest } from './Ingest.ts';
import { RANK_WINDOW_MS } from './MarketRanker.ts';
import { rankPending } from './rankPending.ts';
import { SETTLE_LOOKBACK_MS, settle } from './settle.ts';

/** 7 days for the interface and one day before them to rank series. */
const HISTORY_DAYS = 8;
const RETRY_MS = 30_000;

type Options = { storage: Storage; market: Market; exchange: Exchange };

/**
 * Data of one market. Live trades are saved at once, without ranks while the 24 h before them are incomplete.
 * Meanwhile the loader fills holes behind them, and then the waiting series get their ranks.
 */
export class Feed {
	readonly market: Market;
	isConnected = false;
	#storage: Storage;
	#loader: HistoryLoader;
	#live: Ingest;
	#last: Trade | undefined;
	#closing = new AbortController();
	#isFilling = false;
	#retryAt = 0;
	#prunedTs = 0;
	#saveError: string | null = null;
	#loadError: string | null = null;

	constructor({ storage, market, exchange }: Options) {
		this.market = market;
		this.#storage = storage;
		this.#loader = new HistoryLoader({ storage, market, exchange, signal: this.#closing.signal });
		this.#live = this.#startLive();
	}

	/** isNext is false when trades before this one may be missing. */
	push(trade: Trade, isNext: boolean) {
		if (!isNext) {
			this.#save(() => this.#live.commit(true));
			this.#live = this.#startLive();
		}
		this.#last = trade;
		this.#live.push(trade);
	}

	/** Saves live data and returns new and changed series. */
	flush(): SeriesRow[] {
		const now = this.#last?.ts;
		if (now === undefined) return [];
		const rows = this.#save(() => {
			const added = this.#live.commit();
			this.#prune(now);
			return [...added, ...settle(this.#storage, this.market.id, now - SETTLE_LOOKBACK_MS, now)];
		});
		if (
			rows &&
			!this.#live.ranker &&
			!this.#isFilling &&
			!this.#closing.signal.aborted &&
			Date.now() >= this.#retryAt
		) {
			void this.#fillHistory(dayStart(now) - HISTORY_DAYS * DAY);
		}
		return rows ?? [];
	}

	/** Saves the rest and stops loading history. The feed cannot be used after this. */
	close() {
		this.#closing.abort();
		this.flush();
	}

	status(): Status {
		return {
			market: this.market.id,
			connected: this.isConnected,
			lastTs: this.#last?.ts ?? null,
			price: this.#last?.price ?? null,
			loadingTs: this.#loader.loadingTs,
			error: this.#saveError ?? this.#loadError,
			loaded: this.#storage.segments.list(this.market.id).map(({ fromTs, toTs }) => ({ fromTs, toTs })),
		};
	}

	#startLive() {
		return new Ingest({ storage: this.#storage, market: this.market });
	}

	/** When saving fails, the unsaved trades become a hole that is filled later like any other. */
	#save<T>(work: () => T): T | undefined {
		try {
			const result = work();
			this.#saveError = null;
			return result;
		} catch (error) {
			this.#saveError = this.#report('Cannot save data', error);
			this.#live = this.#startLive();
			return undefined;
		}
	}

	async #fillHistory(startTs: number) {
		this.#isFilling = true;
		try {
			await this.#loader.fillHoles(startTs);
			this.#closing.signal.throwIfAborted();
			this.#startRanking(startTs);
			this.#loadError = null;
		} catch (error) {
			if (this.#closing.signal.aborted) return;
			this.#loadError = this.#report('Cannot load history', error);
			this.#retryAt = Date.now() + RETRY_MS;
		} finally {
			this.#isFilling = false;
		}
	}

	/** Stays synchronous: live trades must not arrive between ranking the stored series and the switch. */
	#startRanking(startTs: number) {
		const { id } = this.market;
		this.#live.commit();
		const segments = this.#storage.segments.list(id);
		// The stream may have been interrupted again: the next flush starts over.
		if (findHole(segments, startTs) || segments.at(-1)?.id !== this.#live.segmentId) return;
		this.#live.ranker = rankPending(this.#storage, id);
		// Also covers series near the joins, whose later prices came from another segment.
		settle(this.#storage, id, startTs, this.#last!.ts);
	}

	#prune(now: number) {
		if (!this.#live.ranker || now - this.#prunedTs < HOUR) return;
		this.#storage.ranks.deleteBefore(this.market.id, now - 2 * RANK_WINDOW_MS);
		this.#prunedTs = now;
	}

	#report(what: string, error: unknown): string {
		console.error(this.market.symbol, what, error);
		return `${what}: ${error instanceof Error ? error.message : String(error)}`;
	}
}
