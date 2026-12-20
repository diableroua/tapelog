import { setImmediate } from 'node:timers/promises';
import type { Trade } from '@tapelog/core';
import type { Market, SeriesRow, Status } from './api.ts';
import { fetchTrades } from './binance.ts';
import { HttpError, readDay } from './binance-archive.ts';
import { DAY, isoDay } from './history.ts';
import { Ingest, MarketRanker, rankPending, settle } from './ingest.ts';
import type { Segment, Storage } from './storage.ts';

/** 7 days for the interface and one day before them to rank series. */
const HISTORY_DAYS = 8;
const CHUNK = 20_000;
const COMMIT_EVERY = 10;
/** A shorter hole is faster to load through REST than from a daily archive. */
const ARCHIVE_MIN_MS = 30 * 60_000;
const RETRY_MS = 30_000;

/** Live trades and history of one market. Live data flows while holes are filled behind it. */
export class Feed {
	readonly market: Market;
	#storage: Storage;
	#live: Ingest;
	#lastId: number | undefined;
	#lastTs: number | null = null;
	#price: number | null = null;
	#filling = false;
	#prunedTs = 0;
	#loadingTs: number | null = null;
	#error: string | null = null;
	connected = false;

	constructor(storage: Storage, market: Market) {
		this.#storage = storage;
		this.market = market;
		this.#live = new Ingest(storage, market);
	}

	push(trade: Trade) {
		if (this.#lastId !== undefined) {
			if (trade.id <= this.#lastId) return;
			if (trade.id > this.#lastId + 1) {
				this.#live.commit(true);
				this.#live = new Ingest(this.#storage, this.market);
			}
		}
		this.#lastId = trade.id;
		this.#lastTs = trade.ts;
		this.#price = trade.price;
		this.#live.push(trade);
	}

	/** Saves live data and returns new and changed series. */
	flush(): SeriesRow[] {
		const added = this.#live.commit();
		if (!this.#live.ranker && !this.#filling) void this.#fill();
		if (this.#lastTs === null) return added;
		if (this.#live.ranker && this.#lastTs - this.#prunedTs > 3600_000) {
			this.#prunedTs = this.#lastTs;
			this.#storage.pruneRanks(this.market.id, this.#lastTs - 2 * DAY);
		}
		const changed = settle(this.#storage, this.market.id, this.#lastTs - 310_000, this.#lastTs);
		return [...added, ...changed];
	}

	status(): Status {
		return {
			market: this.market.id,
			connected: this.connected,
			lastTs: this.#lastTs,
			price: this.#price,
			loadingTs: this.#loadingTs,
			error: this.#error,
			loaded: this.#storage.segments(this.market.id).map(({ fromTs, toTs }) => ({ fromTs, toTs })),
		};
	}

	async #fill() {
		if (this.#lastTs === null) return;
		this.#filling = true;
		try {
			const startTs = Math.floor(this.#lastTs / DAY) * DAY - HISTORY_DAYS * DAY;
			for (;;) {
				const segments = this.#storage.segments(this.market.id).filter((s) => s.toTs >= startTs);
				const first = segments[0];
				if (!first) return; // live trades are not saved yet
				if (first.fromTs > startTs + 60_000) await this.#fillHole(undefined, first, startTs);
				else if (segments[1]) await this.#fillHole(first, segments[1], first.toTs);
				else break;
			}
			// No await from here: live trades must not arrive between ranking and the switch.
			this.#live.commit();
			this.#live.ranker = rankPending(this.#storage, this.market.id);
			// Also covers series near the joins, whose later prices came from another segment.
			settle(this.#storage, this.market.id, startTs, this.#lastTs);
			this.#error = null;
		} catch (error) {
			console.error(this.market.symbol, error);
			this.#error = error instanceof Error ? error.message : String(error);
			await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
		} finally {
			this.#filling = false;
			this.#loadingTs = null;
		}
	}

	async #fillHole(left: Segment | undefined, right: Segment, startTs: number) {
		const { id, symbol } = this.market;
		const ranker = new MarketRanker(
			left?.fromTs ?? startTs,
			left ? this.#storage.ranks(id, left.toTs - DAY, left.toTs + 1) : [],
		);
		const ingest = new Ingest(this.#storage, this.market, ranker);
		let nextId = left && left.toId + 1;
		let ts = startTs;
		let settledTs = startTs;

		const save = (final = false) => {
			ingest.commit(final);
			settle(this.#storage, id, settledTs - 310_000, ts);
			settledTs = ts;
		};
		const take = (trade: Trade) => {
			if (trade.id >= right.fromId || (nextId !== undefined && trade.id < nextId)) return;
			if (nextId !== undefined && trade.id > nextId) throw new Error(`Missing trades ${nextId}–${trade.id - 1}`);
			nextId = trade.id + 1;
			ts = trade.ts;
			ingest.push(trade);
		};

		while (nextId === undefined || nextId < right.fromId) {
			this.#loadingTs = ts;
			const dayEnd = (Math.floor(ts / DAY) + 1) * DAY;
			const day = await this.#archiveDay(symbol, ts, Math.min(dayEnd, right.fromTs), nextId === undefined);
			if (day) {
				let n = 0;
				for (const trade of day) {
					take(trade);
					if (++n % CHUNK) continue;
					if (n % (CHUNK * COMMIT_EVERY) === 0) save();
					this.#loadingTs = ts;
					await setImmediate(); // let live trades in
				}
				save();
				ts = Math.max(ts, Math.min(dayEnd, right.fromTs));
			} else {
				if (nextId === undefined) throw new Error(`No archive for ${isoDay(ts)}`);
				const trades = await fetchTrades(symbol, nextId);
				if (!trades.length) throw new Error('Binance returned no trades');
				trades.forEach(take);
				save();
			}
		}
		save(true);
	}

	async #archiveDay(
		symbol: string,
		ts: number,
		toTs: number,
		required: boolean,
	): Promise<Iterable<Trade> | undefined> {
		const isClosed = Math.floor(ts / DAY) < Math.floor(Date.now() / DAY);
		if (!isClosed || (!required && toTs - ts < ARCHIVE_MIN_MS)) return;
		try {
			return await readDay(symbol, isoDay(ts));
		} catch (error) {
			if (error instanceof HttpError && error.status === 404) return;
			throw error;
		}
	}
}
