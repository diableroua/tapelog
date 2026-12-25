import { useQuery } from '@tanstack/react-query';
import { levelsQuery } from './queries';
import type { LevelQuery } from './types';

/** Levels of the markets and their summary, see `levelsQuery`. */
export function useLevelsView(markets: number[], query: LevelQuery | undefined) {
  const { data, failureReason } = useQuery(levelsQuery(markets, query));
  return { data, error: failureReason?.message };
}
