import { DEFAULTS, SECOND, SeriesRanker, labelOf } from '@tapelog/core';
import type { RankEntry, RankFields, Segment, Storage } from '../storage/index.ts';
import { isShortHole } from './findHole.ts';

/** Smaller series are counted in levels but not stored one by one. */
const MIN_SIZE_RANK = 90;
export const RANK_WINDOW_MS = DEFAULTS.windowMs;
export const UNRANKED: RankFields = { sizeRank: null, efficiency: null, label: null };

/** Ranks series against the 24 h before them, as long as those 24 h have no holes longer than a short one. */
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

/** Whether the last segment and those joined to it by short holes have 24 h of trades, enough to rank after them. */
export const hasFullWindow = (storage: Pick<Storage, 'bars'>, market: number, segments: Segment[]): boolean =>
	segments.length > 0 &&
	segments.at(-1)!.toTs - warmupFrom(storage, market, segments, segments.length - 1) >= RANK_WINDOW_MS;

/** When the warm-up of the segment began: at the first trade after the last hole that is not short. */
export function warmupFrom(storage: Pick<Storage, 'bars'>, market: number, segments: Segment[], index: number): number {
	while (index > 0 && isShortHole(segments[index - 1], segments[index]!)) index--;
	return coveredFrom(storage, market, segments[index]!);
}

/** When trades of the segment begin. Its own start can be earlier: a new ticker was not traded yet. */
function coveredFrom({ bars }: Pick<Storage, 'bars'>, market: number, { fromTs }: Segment): number {
	const first = bars.next(market, fromTs - (fromTs % SECOND));
	return Math.max(fromTs, first?.ts ?? fromTs);
}
