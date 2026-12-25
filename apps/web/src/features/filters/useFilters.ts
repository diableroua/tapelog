import { useCallback, useEffect, useState } from 'react';
import type { Market } from '../../api';
import { parseFilters } from './helpers';
import type { Filters, MarketFilters, View } from './types';

const STORAGE_KEY = 'tapelog.filters';

/** Filters that survive a reload. Every change builds on the latest state, so changes in a row add up. */
export function useFilters(markets: Market[]) {
  const [filters, setFilters] = useState(() =>
    parseFilters(localStorage.getItem(STORAGE_KEY), markets),
  );
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(filters));
  }, [filters]);
  const update = useCallback(
    (patch: Partial<Filters>) => setFilters((old) => ({ ...old, ...patch })),
    [],
  );
  const updateView = useCallback(
    (patch: Partial<View> | ((view: View) => Partial<View>)) =>
      setFilters((old) => ({
        ...old,
        view: { ...old.view, ...(typeof patch === 'function' ? patch(old.view) : patch) },
      })),
    [],
  );
  const updateMarket = useCallback(
    (market: number, patch: MarketFilters) =>
      setFilters((old) => ({
        ...old,
        markets: { ...old.markets, [market]: { ...old.markets[market], ...patch } },
      })),
    [],
  );
  return { filters, update, updateView, updateMarket };
}
