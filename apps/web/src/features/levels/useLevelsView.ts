import { request, type LevelsView } from '../../api';
import { usePolling } from '../../hooks';
import { toParams } from './helpers';
import type { LevelQuery } from './types';

const REFRESH_MS = 3000;
/** Long periods take seconds to calculate. */
const SLOW_REFRESH_MS = 15_000;

/** Levels of the markets and their summary. The first market is the reference. Nothing is asked without markets. */
export function useLevelsView(markets: number[], query: LevelQuery) {
	const isSlow = query.period.name === '7d' || query.period.name === 'custom';
	return usePolling(
		() =>
			markets.length
				? request<LevelsView>('levels', { markets: markets.join(','), ...toParams(query, Date.now()) })
				: Promise.resolve({ columns: [], summary: [] }),
		isSlow ? SLOW_REFRESH_MS : REFRESH_MS,
		JSON.stringify([markets, query]),
	);
}
