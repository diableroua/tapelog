import { useCallback, useEffect, useState } from 'preact/hooks';
import type { Market } from '../../api';
import { parseFilters, switchMarket } from './helpers';
import type { Filters } from './types';

const STORAGE_KEY = 'tapelog.filters';

/** Filters that survive a reload. */
export function useFilters(markets: Market[]) {
	const [filters, setFilters] = useState(() => parseFilters(localStorage.getItem(STORAGE_KEY), markets));
	useEffect(() => localStorage.setItem(STORAGE_KEY, JSON.stringify(filters)), [filters]);
	// Builds on the latest state, so several changes in a row do not undo each other.
	const update = useCallback((patch: Partial<Filters>) => setFilters((old) => ({ ...old, ...patch })), []);
	const selectMarket = useCallback(
		(market: Market) => setFilters((old) => ({ ...old, ...switchMarket(old, market) })),
		[],
	);
	return { filters, update, selectMarket };
}
