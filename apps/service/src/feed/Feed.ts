import { setImmediate } from 'node:timers/promises';
import type { Market, SeriesRow, Status } from '@tapelog/contracts';
import { DAY, DEFAULTS, HOUR, MINUTE, SECOND, dayStart, type Trade } from '@tapelog/core';
import type { Exchange, TradePoint } from '@tapelog/exchanges';
import type { Segment, Storage } from '../storage/index.ts';
import { HistoryLoader } from './HistoryLoader.ts';
import { Ingest } from './Ingest.ts';
import { SHORT_RETRY_MS } from './findHole.ts';
import { RANK_WINDOW_MS, hasFullWindow, rankerAt } from './MarketRanker.ts';
import { rankPending } from './rankPending.ts';
import { SETTLE_LOOKBACK_MS, settle } from './settle.ts';

/**
 * A short hole is filled until 24 h after it are stored, and its series need the 24 h before it.
 * The hour covers the time since the last pruning.
 */
const RANK_KEEP_MS = SHORT_RETRY_MS + DEFAULTS.shortHoleMs + RANK_WINDOW_MS + HOUR;
/** 7 days for the interface and one day before them to rank series. */
const HISTORY_DAYS = 8;
const RETRY_MS = 30_000;
/** The delay doubles with every failure up to this one: the exchange may never give the trades. */
const MAX_RETRY_MS = 30 * MINUTE;
/** How long loading has to fail before ranking starts without the missing trades. */
const GIVE_UP_MS = HOUR;
/** The hour may have passed in sleep, so it has to fail this many times too. */
const GIVE_UP_FAILURES = 5;
/** Failed attempts after which ranking goes on across a short hole: about 3.5 min with the delays. */
const SHORT_HOLE_FAILURES = 3;

type Options = { storage: Storage; market: Market; exchange: Exchange };

/**
 * Data of one market. Live trades are saved at once, without ranks while the 24 h before them are incomplete.
 * Meanwhile the loader fills holes behind them, and then the waiting series get their ranks.
 * A hole that cannot be filled becomes permanent when 24 h after it are stored, see #canGiveUp and findHole.
 * Ranking waits for a short hole only for a few attempts, but it is still tried again until then.
 */
export class Feed {
	readonly market: Market;
	/** The last stored trade. A first trade that is next to it continues its segment. */
	readonly after: TradePoint | undefined;
	isConnected = false;
	#storage: Storage;
	#loader: HistoryLoader;
	#live: Ingest;
	#last: Trade | undefined;
	#closing = new AbortController();
	/** True when holes are filled or given up, and all series are ranked and settled. */
	#isReady = false;
	#isFilling = false;
	#isRanking = false;
	#isSettling = false;
	/** Series of loaded history and of the joins are settled. */
	#isSettled = false;
	#failures = 0;
	#retryAt = 0;
	#failingSince: number | undefined;
	/** What happened after series is known up to here. */
	#settledTs: number | undefined;
	#prunedTs = 0;
	#saveError: string | null = null;
	#loadError: string | null = null;

	constructor({ storage, market, exchange }: Options) {
		this.market = market;
		this.#storage = storage;
		this.#loader = new HistoryLoader({ storage, market, exchange, signal: this.#closing.signal });
		const stored = storage.segments.list(market.id).at(-1);
		this.after = stored && { id: stored.lastId, ts: stored.toTs };
		this.#live = this.#startLive(stored);
	}

	/** isNext is false when trades before this one may be missing. */
	push(trade: Trade, isNext: boolean) {
		if (!isNext) {
			this.#save(() => this.#live.commit(true));
			this.#live = this.#startLive();
			this.#forgetFailures();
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
			// Counted from the last time, not from now: a quiet ticker can be silent for longer than the lookback.
			const changed = settle(this.#storage, this.market.id, (this.#settledTs ?? now) - SETTLE_LOOKBACK_MS, now);
			this.#settledTs = now;
			return [...added, ...changed];
		});
		if (
			rows &&
			!this.#isReady &&
			!this.#isFilling &&
			!this.#closing.signal.aborted &&
			Date.now() >= this.#retryAt
		) {
			void this.#fillHistory(dayStart(now) - HISTORY_DAYS * DAY);
		}
		return rows ?? [];
	}

	/**
	 * Saves the rest and stops loading history. The feed cannot be used after this.
	 * Open series end here: a feed that continues the segment cannot continue them.
	 */
	close() {
		this.#closing.abort();
		this.#save(() => this.#live.commit(true));
		this.flush();
	}

	status(): Status {
		return {
			market: this.market.id,
			connected: this.isConnected,
			lastTs: this.#last?.ts ?? null,
			price: this.#last?.price ?? null,
			loadingTs:
				this.#loader.loadingTs ?? (this.#isRanking || this.#isSettling ? (this.#last?.ts ?? null) : null),
			error: this.#saveError ?? this.#loadError,
			loaded: this.#storage.segments.list(this.market.id).map(({ fromTs, toTs }) => ({ fromTs, toTs })),
		};
	}

	/** Trades after a possible loss, or trades that continue the stored segment. */
	#startLive(stored?: Segment) {
		this.#isReady = false;
		if (!stored) return new Ingest({ storage: this.#storage, market: this.market });
		const fromTs = stored.fromTs - (stored.fromTs % SECOND);
		const priceBefore = this.#storage.bars.lastClose(this.market.id, fromTs, stored.toTs);
		return new Ingest({ storage: this.#storage, market: this.market, segmentId: stored.id, priceBefore });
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
		this.#loadError = null;
		try {
			const { hasFilled, failure } = await this.#loader
				.fillHoles(startTs)
				.catch((error: unknown) => ({ hasFilled: false, failure: { error, isShortOnly: false } }));
			// A short hole that is tried again is not an error: it shows as a gap.
			if (failure) this.#failLoading(failure.error, !failure.isShortOnly);
			if (this.#closing.signal.aborted) return;
			if (hasFilled) this.#isSettled = false;
			const live = this.#live;
			if (live.ranker) {
				// The ranker has to count the series of a hole filled late, as one built after a restart would.
				if (hasFilled && !this.#restartRanker(live)) return;
			} else {
				// After an interruption the hole is not known until something after it is saved. The next flush does that.
				const last = this.#storage.segments.list(this.market.id).at(-1);
				if (last?.id !== live.segmentId) return;
				const options = { isPendingOnly: true, isLongOnly: this.#canPassShort() };
				if (this.#loader.findHole(startTs, options) && !this.#canGiveUp()) {
					await this.#settleHistory(); // later holes may be filled
					return;
				}
				this.#isRanking = true;
				if (!(await this.#startRanking(live))) return;
				this.#isSettled = false;
			}
			if (!this.#isSettled) await this.#settleHistory();
			if (live !== this.#live || this.#loader.findHole(startTs)) return; // a short hole is tried again later
			this.#loadError = null; // what failed is filled or permanent now
			this.#isReady = true;
			this.#forgetFailures();
		} catch (error) {
			this.#failLoading(error);
		} finally {
			this.#isFilling = false;
			this.#isRanking = false;
		}
	}

	/**
	 * Ranking makes the holes before it permanent. One error is not enough for that, even when 24 h after the hole
	 * are stored already, and errors without a connection say nothing about the hole.
	 */
	#canGiveUp(): boolean {
		return (
			this.isConnected &&
			this.#failures >= GIVE_UP_FAILURES &&
			this.#failingSince !== undefined &&
			Date.now() - this.#failingSince >= GIVE_UP_MS &&
			hasFullWindow(this.#storage, this.market.id, this.#storage.segments.list(this.market.id))
		);
	}

	/** A short hole holds ranking back only for a few attempts: it is still tried after that. */
	#canPassShort(): boolean {
		return this.isConnected && this.#failures >= SHORT_HOLE_FAILURES;
	}

	/** Returns false when saving failed: the next flush starts over. */
	#restartRanker(live: Ingest): boolean {
		// No pause from the save to the switch: a live series in between would be missing from the new ranker.
		if (!this.#save(() => live.commit())) return false;
		const { id } = this.market;
		const segments = this.#storage.segments.list(id);
		const ts = (this.#storage.ranks.lastRankedTs(id) ?? 0) + 1;
		live.ranker = rankerAt(this.#storage, id, segments, segments.length - 1, ts);
		return true;
	}

	/** Returns false when the stream was interrupted or saving failed meanwhile: the next flush starts over. */
	async #startRanking(live: Ingest): Promise<boolean> {
		const ranking = rankPending(this.#storage, this.market.id);
		for (;;) {
			if (live !== this.#live || this.#closing.signal.aborted) return false;
			// No pause from here to the switch: a live series in between would stay without ranks.
			if (!this.#save(() => live.commit())) return false;
			const step = ranking.next();
			if (step.done) {
				live.ranker = step.value;
				return true;
			}
			await setImmediate();
		}
	}

	/** Series near the joins get their later prices from another segment, and new labels need a check for reversal. */
	async #settleHistory() {
		this.#isSettling = true;
		try {
			const startTs = this.#storage.series.firstUnsettledTs(this.market.id) ?? Infinity;
			for (let fromTs = startTs; fromTs < this.#last!.ts; fromTs += HOUR) {
				if (this.#closing.signal.aborted) return;
				const now = this.#last!.ts;
				settle(this.#storage, this.market.id, fromTs, now, Math.min(fromTs + HOUR, now));
				await setImmediate();
			}
			this.#isSettled = true;
		} finally {
			this.#isSettling = false;
		}
	}

	#forgetFailures() {
		this.#failures = 0;
		this.#retryAt = 0;
		this.#failingSince = undefined;
	}

	#failLoading(error: unknown, isShown = true) {
		if (this.#closing.signal.aborted) return;
		this.#failingSince ??= Date.now();
		const message = this.#report('Cannot load history', error);
		if (isShown) this.#loadError = message;
		this.#retryAt = Date.now() + Math.min(MAX_RETRY_MS, RETRY_MS * 2 ** this.#failures++);
	}

	#prune(now: number) {
		if (!this.#live.ranker || now - this.#prunedTs < HOUR) return;
		this.#storage.ranks.deleteBefore(this.market.id, now - RANK_KEEP_MS);
		this.#prunedTs = now;
	}

	#report(what: string, error: unknown): string {
		console.error(this.market.symbol, what, error);
		return `${what}: ${error instanceof Error ? error.message : String(error)}`;
	}
}
