import { setImmediate } from 'node:timers/promises';
import type { Market } from '@tapelog/contracts';
import type { Exchange } from '@tapelog/exchanges';
import type { Segment, Storage } from '../storage/index.ts';
import { findHole, type FoundHole } from './findHole.ts';
import { HoleWriter } from './HoleWriter.ts';

type Options = { storage: Storage; market: Market; exchange: Exchange; signal: AbortSignal };
type FillResult = { hasFilled: boolean; failure: { error: unknown; isShortOnly: boolean } | undefined };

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

	findHole(
		startTs: number,
		options: { skipped?: Set<Segment['firstId']>; isPendingOnly?: boolean; isLongOnly?: boolean } = {},
	): FoundHole | undefined {
		const { id } = this.#market;
		const rankedTs = this.#storage.ranks.lastRankedTs(id);
		return findHole(this.#storage.segments.list(id), { startTs, rankedTs, ...options });
	}

	/**
	 * A hole that cannot be filled does not stop the others. Returns whether something was filled, and the first
	 * error with whether only short holes failed.
	 */
	async fillHoles(startTs: number): Promise<FillResult> {
		const errors: unknown[] = [];
		const failed = new Set<Segment['firstId']>();
		let hasFilled = false;
		let isShortOnly = true;
		let isWaiting = false;
		try {
			let hole;
			while ((hole = this.findHole(startTs, { skipped: failed }))) {
				try {
					// Ranks after a hole that is still to be filled would be wrong, and would make it permanent.
					// Series after a late one are ranked already.
					await this.#fill(hole, hole.left?.toTs ?? startTs, !isWaiting);
					hasFilled = true;
				} catch (error) {
					this.#signal.throwIfAborted();
					errors.push(error);
					failed.add(hole.right.firstId);
					isShortOnly &&= hole.isShort;
					isWaiting ||= !hole.isLate;
				}
			}
		} finally {
			this.#loadingTs = null;
		}
		return { hasFilled, failure: errors.length ? { error: errors[0], isShortOnly } : undefined };
	}

	async #fill({ left, right, isShort }: FoundHole, fromTs: number, isRanking: boolean) {
		// A short hole is tried often and usually gives nothing: it shows as loading only when trades come.
		this.#loadingTs = isShort ? null : fromTs;
		const batches = this.#exchange.loadHole(this.#market, {
			after: left && { id: left.lastId, ts: left.toTs },
			fromTs,
			before: { id: right.firstId, ts: right.fromTs },
		});
		let writer: HoleWriter | undefined;
		for await (const trades of batches) {
			this.#signal.throwIfAborted();
			// Created only now: preparing it takes time, and a hole may give nothing at every attempt.
			writer ??= new HoleWriter({
				storage: this.#storage,
				market: this.#market,
				hole: { left, right },
				fromTs,
				isRanking,
			});
			this.#loadingTs = writer.add(trades);
			await setImmediate(); // let live trades in
		}
		this.#signal.throwIfAborted();
		const segmentId = writer ? writer.finish() : left?.id;
		if (segmentId !== undefined) this.#storage.segments.join(segmentId, right.id);
		// The first trade may come long after the start: a quiet or a new ticker.
		if (!left) this.#storage.segments.startFrom(right.id, fromTs);
	}
}
