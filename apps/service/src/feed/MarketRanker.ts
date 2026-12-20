import { DEFAULTS, SeriesRanker, labelOf, type Ranks } from '@tapelog/core';
import type { RankEntry, RankFields } from '../storage/index.ts';

/** Smaller series are counted in levels but not stored one by one. */
const MIN_SIZE_RANK = 90;
export const RANK_WINDOW_MS = DEFAULTS.windowMs;

/** Ranks series against the 24 h before them, as long as those 24 h have no holes. */
export class MarketRanker {
	#ranker = new SeriesRanker();
	#coveredFromTs: number;

	/** `past` are ranked series of the 24 h before the first one to rank. */
	constructor(coveredFromTs: number, past: RankEntry[] = []) {
		this.#coveredFromTs = coveredFromTs;
		for (const { knownTs, size, effect, sizeClass } of past) {
			if (sizeClass !== null) this.#ranker.add(knownTs, size, effect, sizeClass);
		}
	}

	/** Fills sizeClass of the entry. Returns undefined while less than 24 h are known. */
	rank(entry: RankEntry): Ranks | undefined {
		const ranks = this.#ranker.rank(entry.knownTs, entry.size, entry.effect);
		// The very first series has nothing to compare with and counts as small.
		entry.sizeClass = ranks?.sizeClass ?? 0;
		return entry.knownTs - this.#coveredFromTs >= RANK_WINDOW_MS ? ranks : undefined;
	}
}

/** undefined when the series is too small to be stored or could not be ranked. */
export function toRankFields(ranks: Ranks | undefined, effectBps: number): RankFields | undefined {
	if (!ranks || ranks.sizeRank < MIN_SIZE_RANK) return undefined;
	const { sizeRank, efficiency = null } = ranks;
	return { sizeRank, efficiency, label: labelOf(ranks, effectBps) ?? null };
}
