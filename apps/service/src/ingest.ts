import {
	Aggregator,
	DEFAULTS,
	SeriesBuilder,
	SeriesRanker,
	aftermath,
	effectBin,
	labelOf,
	sizeBin,
	type Ranks,
	type Series,
	type Trade,
} from '@tapelog/core';
import type { Market, SeriesRow } from './api.ts';
import type { RankEntry, Segment, Storage } from './storage.ts';

/** Smaller series are counted in levels but not stored one by one. */
const MIN_SIZE_RANK = 90;
const SETTLE_MS = 301_000;
const WINDOW = DEFAULTS.windowMs;

/** Ranks series against the 24 h before them. Ready only when those 24 h have no holes. */
export class MarketRanker {
	#ranker = new SeriesRanker();
	#coveredFromTs: number;

	constructor(coveredFromTs: number, past: RankEntry[] = []) {
		this.#coveredFromTs = coveredFromTs;
		for (const { knownTs, size, effect, sizeClass } of past) {
			if (sizeClass !== null) this.#ranker.add(knownTs, size, effect, sizeClass);
		}
	}

	rank(entry: RankEntry): Ranks | undefined {
		const ranks = this.#ranker.rank(entry.knownTs, entry.size, entry.effect);
		// The very first series has nothing to compare with and counts as small.
		entry.sizeClass = ranks?.sizeClass ?? 0;
		return entry.knownTs - this.#coveredFromTs >= WINDOW ? ranks : undefined;
	}
}

const rankFields = (ranks: Ranks | undefined, effectBps: number) =>
	ranks && ranks.sizeRank >= MIN_SIZE_RANK
		? { sizeRank: ranks.sizeRank, efficiency: ranks.efficiency ?? null, label: labelOf(ranks, effectBps) ?? null }
		: null;

/** Turns consecutive trades of one market into stored rows. */
export class Ingest {
	/** Without a ranker all series are stored and wait for rankPending. */
	ranker: MarketRanker | undefined;
	#storage: Storage;
	#market: Market;
	#builder = new SeriesBuilder(DEFAULTS.gapMs);
	#aggregator: Aggregator;
	#segment: Segment | undefined;
	#series: SeriesRow[] = [];
	#ranks: RankEntry[] = [];

	constructor(storage: Storage, market: Market, ranker?: MarketRanker) {
		this.#storage = storage;
		this.#market = market;
		this.#aggregator = new Aggregator(market.baseStep);
		this.ranker = ranker;
	}

	push(trade: Trade) {
		this.#segment ??= { fromId: trade.id, toId: trade.id, fromTs: trade.ts, toTs: trade.ts };
		this.#segment.toId = trade.id;
		this.#segment.toTs = trade.ts;
		for (const series of this.#builder.push(trade)) this.#add(series);
		this.#aggregator.push(trade);
	}

	#add({ side, startTs, knownTs, priceBefore, lastPrice, usd, trades, effectBps }: Series) {
		const entry: RankEntry = { knownTs, side, size: sizeBin(usd), effect: effectBin(effectBps), sizeClass: null };
		const fields = this.ranker
			? rankFields(this.ranker.rank(entry), effectBps)
			: { sizeRank: null, efficiency: null, label: null };
		this.#ranks.push(entry);
		if (!fields) return;
		this.#series.push({
			market: this.#market.id,
			knownTs,
			side,
			startTs,
			priceBefore,
			lastPrice,
			usd,
			trades,
			effectBps,
			...fields,
			ret10: null,
			ret60: null,
			ret300: null,
			revertedTs: null,
		});
	}

	/** Saves everything processed so far and returns the new series. */
	commit(final = false): SeriesRow[] {
		if (final) for (const series of this.#builder.advance(Infinity)) this.#add(series);
		if (!this.#segment) return [];
		const series = this.#series;
		this.#storage.write(this.#market.id, {
			segment: this.#segment,
			...this.#aggregator.drain(),
			series,
			ranks: this.#ranks,
		});
		this.#segment = undefined;
		this.#series = [];
		this.#ranks = [];
		return series;
	}
}

/** Ranks series stored without ranks, in time order. Returns the ranker, ready to continue. */
export function rankPending(storage: Storage, market: number): MarketRanker {
	const segment = storage.segments(market).at(-1);
	const first = storage.firstUnranked(market) ?? segment!.toTs + 1;
	const ranker = new MarketRanker(segment!.fromTs, storage.ranks(market, first - WINDOW, first));
	storage.transaction(() => {
		const rows = new Map(storage.seriesSince(market, first).map((r) => [`${r.knownTs}:${r.side}`, r]));
		for (const entry of storage.ranks(market, first)) {
			const row = rows.get(`${entry.knownTs}:${entry.side}`);
			const ranks = ranker.rank(entry);
			storage.setRanks(market, entry, row ? rankFields(ranks, row.effectBps) : null);
		}
	});
	return ranker;
}

/** Fills in what happened after series, as known by `now`. Returns the changed rows. */
export function settle(storage: Storage, market: number, fromTs: number, now: number): SeriesRow[] {
	const rows = storage.unsettled(market, fromTs, now);
	if (!rows.length) return [];
	const bars = storage.bars(market, rows[0]!.knownTs - 11_000, now);
	let start = 0;
	const changed = [];
	for (const row of rows) {
		while (start < bars.length && bars[start]!.ts < row.knownTs - 11_000) start++;
		let end = start;
		while (end < bars.length && bars[end]!.ts <= row.knownTs + SETTLE_MS) end++;
		const { retention, revertedTs } = aftermath(row, bars.slice(start, end), now);
		const next = {
			...row,
			ret10: retention[0]!,
			ret60: retention[1]!,
			ret300: retention[2]!,
			revertedTs: row.label === 'pushed' ? revertedTs : null,
			settled: now >= row.knownTs + SETTLE_MS,
		};
		const same =
			next.ret10 === row.ret10 &&
			next.ret60 === row.ret60 &&
			next.ret300 === row.ret300 &&
			next.revertedTs === row.revertedTs;
		if (next.settled || !same) changed.push(next);
	}
	storage.settle(changed);
	return changed.map(({ settled: _, ...row }) => row);
}
