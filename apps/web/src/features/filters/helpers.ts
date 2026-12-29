import type { Market } from '../../api';
import { PERIODS, type Period } from '../../lib';
import {
  DEFAULT_FILTERS,
  DEFAULT_STEP_INDEX,
  HORIZONS_MIN,
  ONE_STEP_BPS,
  RANGES_PCT,
  REACTIONS_BPS,
  REACTION_RETURN_SHARE,
} from './constants';
import type { Filters, MarketFilters, View } from './types';

type Saved = Record<string, unknown>;

const isRecord = (value: unknown): value is Saved =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isPeriod = (value: unknown): value is Period => {
  if (!isRecord(value)) return false;
  if (value.name !== 'custom') return Object.hasOwn(PERIODS, String(value.name));
  return Number.isFinite(value.from) && Number.isFinite(value.to);
};

const pick = <T>(options: readonly T[], value: unknown, fallback: T) =>
  options.includes(value as T) ? (value as T) : fallback;
const isSize = (value: unknown): value is number => Number.isFinite(value) && Number(value) >= 0;

/** Key of View.chosen. */
export const chosenKey = ({ exchange, base }: Pick<Market, 'exchange' | 'base'>) =>
  `${exchange}:${base}`;

/** Steps that every shown market offers. Without any in common, the steps of the first market. */
export function stepOptions(markets: Pick<Market, 'steps'>[]): number[] {
  const [first, ...others] = markets;
  if (!first) return [];
  const common = first.steps.filter((step) =>
    others.every((market) => market.steps.includes(step)),
  );
  return common.length ? common : first.steps;
}

/** The remembered step if it is offered, else a default one. */
export const stepOf = (steps: number[], saved: MarketFilters | undefined) =>
  pick(steps, saved?.step, steps[Math.min(DEFAULT_STEP_INDEX, steps.length - 1)]!);

/**
 * The smallest reaction size of at least one step at this price, Infinity when every size is smaller.
 * `previous` is the last answer for the same step: a smaller size than that returns only with a margin, and it stays
 * while the price is unknown. null when no price was known yet: no size has been refused, so none needs the margin.
 */
export function smallestReaction(
  step: number,
  price: number | null,
  previous: number | null = null,
): number | null {
  if (price === null) return previous;
  const fits = (xBps: number) => {
    const margin = xBps < (previous ?? 0) ? 1 + REACTION_RETURN_SHARE : 1;
    return xBps * price >= step * 10_000 * margin;
  };
  return REACTIONS_BPS.find(fits) ?? Infinity;
}

/**
 * Sizes to choose from. Without any price (null) only one step is known to be allowed. Before the service has
 * reported (undefined) only the remembered size is listed.
 */
export function reactionOptions(smallest: number | null | undefined, saved: number): number[] {
  if (smallest === undefined) return [saved];
  if (smallest === null) return [ONE_STEP_BPS];
  const fitting = REACTIONS_BPS.filter((xBps) => xBps >= smallest);
  return fitting.length ? fitting : [ONE_STEP_BPS];
}

/** The remembered size, or the closest larger one when it is not offered. */
export const reactionOf = (options: number[], saved: number) =>
  options.find((xBps) => xBps >= saved) ?? options.at(-1)!;

/** Sizes differ a lot between tickers, so by default the tape of a market has no minimum. */
export const minUsdOf = (saved: MarketFilters | undefined) =>
  isSize(saved?.minUsd) ? saved.minUsd : 0;

/** Filters saved before the screen showed several exchanges name one market: its coin becomes the view. */
function fromOldFilters(saved: Saved, markets: Market[]): Saved {
  const others = isRecord(saved.others) ? saved.others : {};
  const market = markets.find(({ id }) => id === saved.market);
  if (!market) return { ...saved, markets: others };
  return {
    ...saved,
    view: {
      base: market.base,
      hidden: [],
      chosen: { [chosenKey(market)]: market.id },
    },
    markets: { ...others, [market.id]: { step: saved.step, minUsd: saved.minUsd } },
  };
}

/**
 * A view saved while there were several market types, in the present form. Of spot and COIN-M nothing is kept: the same
 * name can be another coin there, and their tickers must not take the place of USD-M ones.
 */
function withoutType({ type, ...view }: Saved): Saved {
  if (type !== 'usdm') return {};
  const chosen = Object.entries(isRecord(view.chosen) ? view.chosen : {}).flatMap(([key, id]) => {
    const [, exchange, base] = /^([^:]+):usdm:(.+)$/.exec(key) ?? [];
    return exchange && base ? [[chosenKey({ exchange, base }), id]] : [];
  });
  return { ...view, chosen: Object.fromEntries(chosen) };
}

/** The saved view, or the first recorded coin. No coin while nothing is recorded: the user chooses. */
function parseView(saved: unknown, firstBase: string): View {
  const known = isRecord(saved) ? saved : {};
  const view = 'type' in known ? withoutType(known) : known;
  const chosen = isRecord(view.chosen) ? view.chosen : {};
  return {
    base: typeof view.base === 'string' && view.base !== '' ? view.base : firstBase,
    hidden: Array.isArray(view.hidden)
      ? view.hidden.filter((name) => typeof name === 'string')
      : [],
    chosen: Object.fromEntries(
      Object.entries(chosen).filter(([, id]) => Number.isInteger(id)),
    ) as View['chosen'],
  };
}

function readJson(json: string | null): Saved {
  try {
    const saved: unknown = JSON.parse(json ?? '{}');
    return isRecord(saved) ? saved : {};
  } catch {
    return {};
  }
}

/** Saved filters may come from an older version: every invalid value is replaced by the default. */
export function parseFilters(json: string | null, markets: Market[]): Filters {
  const parsed = readJson(json);
  const saved =
    'market' in parsed && !('view' in parsed) ? fromOldFilters(parsed, markets) : parsed;
  return {
    view: parseView(saved.view, markets[0]?.base ?? ''),
    markets: isRecord(saved.markets) ? (saved.markets as Filters['markets']) : {},
    period: isPeriod(saved.period) ? saved.period : DEFAULT_FILTERS.period,
    rangePct: pick(RANGES_PCT, saved.rangePct, DEFAULT_FILTERS.rangePct),
    xBps: pick(REACTIONS_BPS, saved.xBps, DEFAULT_FILTERS.xBps),
    horizonMin: pick(HORIZONS_MIN, saved.horizonMin, DEFAULT_FILTERS.horizonMin),
    followPrice:
      typeof saved.followPrice === 'boolean' ? saved.followPrice : DEFAULT_FILTERS.followPrice,
    labels: typeof saved.labels === 'boolean' ? saved.labels : DEFAULT_FILTERS.labels,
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
