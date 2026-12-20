import type { Market } from '../../api';
import { PERIODS, type Period } from '../../lib';
import { DEFAULT_FILTERS, HORIZONS_MIN, RANGES_PCT, REACTIONS_BPS } from './constants';
import type { Filters, MarketFilters } from './types';

const isPeriod = (value: unknown): value is Period => {
	if (typeof value !== 'object' || value === null || !('name' in value)) return false;
	if (value.name !== 'custom') return Object.hasOwn(PERIODS, String(value.name));
	return 'from' in value && 'to' in value && Number.isFinite(value.from) && Number.isFinite(value.to);
};

const pick = <T>(options: readonly T[], value: T | undefined, fallback: T) =>
	value !== undefined && options.includes(value) ? value : fallback;
const isSize = (value: unknown) => Number.isFinite(value) && Number(value) >= 0;

/** Sizes differ a lot between tickers, so by default the tape of a new one has no minimum. */
const marketFilters = ({ steps }: Market, saved: Partial<MarketFilters> | undefined, minUsd = 0): MarketFilters => ({
	step: pick(steps, saved?.step, steps[2]!),
	minUsd: isSize(saved?.minUsd) ? saved!.minUsd! : minUsd,
});

/** Shows another market with the filters it had before. */
export const switchMarket = ({ market, step, minUsd, others }: Filters, next: Market): Partial<Filters> => ({
	market: next.id,
	others: { ...others, [market]: { step, minUsd } },
	...marketFilters(next, next.id === market ? { step, minUsd } : others[next.id]),
});

/** Saved filters may come from an older version: every invalid value is replaced by the default. */
export function parseFilters(json: string | null, markets: Market[]): Filters {
	let saved: Partial<Filters>;
	try {
		saved = (JSON.parse(json ?? '{}') as Partial<Filters> | null) ?? {};
	} catch {
		saved = {};
	}
	const market = markets.find(({ id }) => id === saved.market) ?? markets[0]!;
	const own = market.id === saved.market ? saved : undefined;
	const defaultMinUsd = market.id === DEFAULT_FILTERS.market ? DEFAULT_FILTERS.minUsd : 0;
	return {
		market: market.id,
		others: typeof saved.others === 'object' && saved.others !== null ? saved.others : {},
		...marketFilters(market, own, defaultMinUsd),
		period: isPeriod(saved.period) ? saved.period : DEFAULT_FILTERS.period,
		rangePct: pick(RANGES_PCT, saved.rangePct, DEFAULT_FILTERS.rangePct),
		xBps: pick(REACTIONS_BPS, saved.xBps, DEFAULT_FILTERS.xBps),
		horizonMin: pick(HORIZONS_MIN, saved.horizonMin, DEFAULT_FILTERS.horizonMin),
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
