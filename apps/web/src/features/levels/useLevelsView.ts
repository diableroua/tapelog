import { request, type LevelsView } from '../../api';
import { usePolling } from '../../hooks';
import { refreshMs, toParams } from './helpers';
import type { LevelQuery } from './types';

const NOTHING: LevelsView = { columns: [], summary: [] };

/** Levels of the markets and their summary. The first market is the reference. Nothing is asked without both. */
export function useLevelsView(markets: number[], query: LevelQuery | undefined) {
  return usePolling(
    (signal) =>
      markets.length && query
        ? request<LevelsView>(
            'levels',
            { markets: markets.join(','), ...toParams(query, Date.now()) },
            'GET',
            signal,
          )
        : Promise.resolve(NOTHING),
    query ? refreshMs(query.period, Date.now()) : null,
    JSON.stringify([markets, query]),
  );
}
