import { MARKETS } from '../../api';
import { PERIODS, type Period } from '../../lib';
import { DEFAULT_FILTERS, HORIZONS_MIN, RANGES_PCT, REACTIONS_BPS } from './constants';
import type { Filters } from './types';

const isPeriod = (value: unknown): value is Period => {
	if (typeof value !== 'object' || value === null || !('name' in value)) return false;
	if (value.name !== 'custom') return Object.hasOwn(PERIODS, String(value.name));
	return 'from' in value && 'to' in value && Number.isFinite(value.from) && Number.isFinite(value.to);
};

/** Saved filters may come from an older version: every invalid value is replaced by the default. */
export function parseFilters(json: string | null): Filters {
	let saved: Partial<Filters>;
	try {
		saved = (JSON.parse(json ?? '{}') as Partial<Filters> | null) ?? {};
	} catch {
		saved = {};
	}
	const pick = <T>(options: readonly T[], value: T | undefined, fallback: T) =>
		value !== undefined && options.includes(value) ? value : fallback;
	const market = MARKETS[saved.market ?? -1] ?? MARKETS[DEFAULT_FILTERS.market]!;
	return {
		market: market.id,
		period: isPeriod(saved.period) ? saved.period : DEFAULT_FILTERS.period,
		step: pick(market.steps, saved.step, market.steps[2]!),
		rangePct: pick(RANGES_PCT, saved.rangePct, DEFAULT_FILTERS.rangePct),
		xBps: pick(REACTIONS_BPS, saved.xBps, DEFAULT_FILTERS.xBps),
		horizonMin: pick(HORIZONS_MIN, saved.horizonMin, DEFAULT_FILTERS.horizonMin),
		minUsd: Number.isFinite(saved.minUsd) && saved.minUsd! >= 0 ? saved.minUsd! : DEFAULT_FILTERS.minUsd,
	};
}

/** Reads thousands of dollars. Empty means no limit, undefined means the text is not a size. */
export function parseMinSize(text: string): number | undefined {
	const value = Number(text.trim().replace(',', '.'));
	return Number.isFinite(value) && value >= 0 ? value * 1000 : undefined;
}

/** Value of a datetime-local field, in local time. */
export const toLocalInput = (ts: number) =>
	new Date(ts - new Date(ts).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
