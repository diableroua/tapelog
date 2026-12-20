import { useCallback, useEffect, useState } from 'preact/hooks';
import { parseFilters } from './helpers';
import type { Filters } from './types';

const STORAGE_KEY = 'tapelog.filters';

/** Filters that survive a reload. */
export function useFilters() {
	const [filters, setFilters] = useState(() => parseFilters(localStorage.getItem(STORAGE_KEY)));
	useEffect(() => localStorage.setItem(STORAGE_KEY, JSON.stringify(filters)), [filters]);
	// Builds on the latest state, so several changes in a row do not undo each other.
	const update = useCallback((patch: Partial<Filters>) => setFilters((old) => ({ ...old, ...patch })), []);
	return [filters, update] as const;
}
