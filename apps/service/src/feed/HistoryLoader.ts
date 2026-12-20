import { setImmediate } from 'node:timers/promises';
import type { Market } from '@tapelog/contracts';
import type { Exchange } from '@tapelog/exchanges';
import type { Storage } from '../storage/index.ts';
import { findHole, type StoredHole } from './findHole.ts';
import { Ingest } from './Ingest.ts';
import { MarketRanker, RANK_WINDOW_MS } from './MarketRanker.ts';
import { SETTLE_LOOKBACK_MS, settle } from './settle.ts';

const COMMIT_MS = 1000;

type Options = { storage: Storage; market: Market; exchange: Exchange; signal: AbortSignal };

/** Fills holes in stored data from the exchange, oldest first. */
export class HistoryLoader {
	#storage: Storage;
	#market: Market;
	#exchange: Exchange;
	#signal: AbortSignal;
	#loadingTs: number | null = null;

	/** After the signal nothing more is saved, and fillHoles throws. */
	constructor({ storage, market, exchange, signal }: Options) {
		this.#storage = storage;
		this.#market = market;
		this.#exchange = exchange;
		this.#signal = signal;
	}

	/** Time reached, null when nothing is loading. */
	get loadingTs() {
		return this.#loadingTs;
	}

	async fillHoles(startTs: number) {
		try {
			let hole;
			while ((hole = findHole(this.#storage.segments.list(this.#market.id), startTs))) {
				await this.#fill(hole, hole.left?.toTs ?? startTs);
			}
		} finally {
			this.#loadingTs = null;
		}
	}

	async #fill({ left, right }: StoredHole, fromTs: number) {
		const { id } = this.#market;
		const past = left ? this.#storage.ranks.range(id, left.toTs - RANK_WINDOW_MS, left.toTs + 1) : [];
		const ranker = new MarketRanker(left?.fromTs ?? fromTs, past);
		const ingest = new Ingest({ storage: this.#storage, market: this.#market, ranker, segmentId: left?.id });
		let reachedTs = fromTs;
		let settledTs = fromTs;
		let committedAt = Date.now();
		const commit = (final = false) => {
			ingest.commit(final);
			settle(this.#storage, id, settledTs - SETTLE_LOOKBACK_MS, reachedTs);
			settledTs = reachedTs;
			committedAt = Date.now();
		};

		this.#loadingTs = fromTs;
		const batches = this.#exchange.loadHole(this.#market, {
			after: left && { id: left.lastId, ts: left.toTs },
			fromTs,
			before: { id: right.firstId, ts: right.fromTs },
		});
		for await (const trades of batches) {
			this.#signal.throwIfAborted();
			for (const trade of trades) ingest.push(trade);
			this.#loadingTs = reachedTs = trades.at(-1)?.ts ?? reachedTs;
			if (Date.now() - committedAt >= COMMIT_MS) commit();
			await setImmediate(); // let live trades in
		}
		this.#signal.throwIfAborted();
		commit(true);
		if (ingest.segmentId !== undefined) this.#storage.segments.join(ingest.segmentId, right.id);
		// The first trade may come long after the start: a quiet or a new ticker.
		if (!left) this.#storage.segments.startFrom(right.id, fromTs);
	}
}
