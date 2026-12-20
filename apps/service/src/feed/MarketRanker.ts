import { DEFAULTS, SECOND, SeriesRanker, labelOf } from '@tapelog/core';
import type { RankEntry, RankFields, Segment, Storage } from '../storage/index.ts';

/** Smaller series are counted in levels but not stored one by one. */
const MIN_SIZE_RANK = 90;
export const RANK_WINDOW_MS = DEFAULTS.windowMs;
export const UNRANKED: RankFields = { sizeRank: null, efficiency: null, label: null };

/** Ranks series against the 24 h before them, as long as those 24 h have no holes. */
export class MarketRanker {
	#ranker = new SeriesRanker();
	#coveredFromTs: number | undefined;

	/** Without coveredFromTs warm-up starts at the first series. `past` are series of the 24 h before it. */
	constructor(coveredFromTs?: number, past: RankEntry[] = []) {
		this.#coveredFromTs = coveredFromTs;
		for (const { knownTs, size, effect, sizeClass } of past) {
			if (sizeClass === null) this.#ranker.rank(knownTs, size, effect);
			else this.#ranker.add(knownTs, size, effect, sizeClass);
		}
	}

	/**
	 * Fills sizeClass of the entry. Returns undefined when the series is too small to be stored.
	 * During warm-up large series are kept, but their ranks stay unknown.
	 */
	rank(entry: RankEntry, effectBps: number): RankFields | undefined {
		this.#coveredFromTs ??= entry.knownTs;
		const ranks = this.#ranker.rank(entry.knownTs, entry.size, entry.effect);
		// The very first series has nothing to compare with and counts as small.
		entry.sizeClass = ranks?.sizeClass ?? 0;
		if (!ranks || ranks.sizeRank < MIN_SIZE_RANK) return undefined;
		if (entry.knownTs - this.#coveredFromTs < RANK_WINDOW_MS) return UNRANKED;
		const { sizeRank, efficiency = null } = ranks;
		return { sizeRank, efficiency, label: labelOf(ranks, effectBps) ?? null };
	}
}

/** Whether the segment has 24 h of trades, enough to rank what comes after them. */
export const hasFullWindow = (storage: Pick<Storage, 'bars'>, market: number, segment: Segment): boolean =>
	segment.toTs - segment.fromTs >= RANK_WINDOW_MS &&
	segment.toTs - coveredFrom(storage, market, segment) >= RANK_WINDOW_MS;

/** When trades of the segment begin. Its own start can be earlier: a new ticker was not traded yet. */
export function coveredFrom({ bars }: Pick<Storage, 'bars'>, market: number, { fromTs }: Segment): number {
	const first = bars.next(market, fromTs - (fromTs % SECOND));
	return Math.max(fromTs, first?.ts ?? fromTs);
}
