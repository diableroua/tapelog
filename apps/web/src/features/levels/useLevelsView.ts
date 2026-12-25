import { skipToken, useQuery } from '@tanstack/react-query';
import { request, type LevelsView } from '../../api';
import { polling } from '../../hooks';
import { refreshMs, toParams } from './helpers';
import type { LevelQuery } from './types';

interface Answer {
  /** An answer is final when it was asked for after the end of the period, not when it arrived after it. */
  askedAt: number;
  view: LevelsView;
}
/** Outside the hook: the same function at every draw. */
const viewOf = ({ view }: Answer) => view;

/** Levels of the markets and their summary. The first market is the reference. Nothing is asked without both. */
export function useLevelsView(markets: number[], query: LevelQuery | undefined) {
  const { data, failureReason } = useQuery({
    queryKey: ['levels', markets, query],
    queryFn:
      markets.length && query
        ? async ({ signal }): Promise<Answer> => {
            const askedAt = Date.now();
            const params = { markets: markets.join(','), ...toParams(query, askedAt) };
            return { askedAt, view: await request<LevelsView>('levels', params, 'GET', signal) };
          }
        : skipToken,
    select: viewOf,
    // `reuseRows` finds the rows that did not change by their level. React Query would compare them by their place in
    // the list, where one new level on top moves them all.
    structuralSharing: false,
    ...polling<Answer>((last) => (query ? refreshMs(query.period, last?.askedAt ?? 0) : null)),
  });
  return { data, error: failureReason?.message };
}
