import type { RankEntry, Storage } from '../storage/index.ts';
import { MarketRanker, RANK_WINDOW_MS, toRankFields } from './MarketRanker.ts';

const keyOf = ({ knownTs, side }: Pick<RankEntry, 'knownTs' | 'side'>) => `${knownTs}:${side}`;

/**
 * Ranks series of the last segment that were stored without ranks, in time order.
 * Returns a ranker that can continue with live series.
 */
export function rankPending(storage: Storage, market: number): MarketRanker {
	const segment = storage.segments.list(market).at(-1);
	if (!segment) throw new Error('Nothing to rank');
	const firstTs = storage.ranks.firstUnrankedTs(market) ?? segment.toTs + 1;
	const ranker = new MarketRanker(segment.fromTs, storage.ranks.range(market, firstTs - RANK_WINDOW_MS, firstTs));
	storage.transaction(() => {
		const rows = new Map(storage.series.since(market, firstTs).map((row) => [keyOf(row), row]));
		for (const entry of storage.ranks.range(market, firstTs)) {
			const ranks = ranker.rank(entry);
			storage.ranks.saveClass(market, entry);
			const row = rows.get(keyOf(entry));
			if (!row) continue;
			const fields = toRankFields(ranks, row.effectBps);
			if (fields) storage.series.saveRanks(row, fields);
			else storage.series.delete(row);
		}
	});
	return ranker;
}
