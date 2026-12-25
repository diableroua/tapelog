import { MARKET_TYPES, type Market, type MarketType, type Venue } from '@tapelog/contracts';
import type { LevelQuery } from '../levels/index.ts';
import { BadRequest } from './BadRequest.ts';

export function readNumber(params: URLSearchParams, name: string): number {
  const text = params.get(name);
  const value = text ? Number(text) : NaN;
  if (!Number.isFinite(value)) throw new BadRequest(`Invalid ${name}`);
  return value;
}

export function readMarket(params: URLSearchParams, markets: Market[]): Market {
  const id = readNumber(params, 'market');
  const market = markets.find((item) => item.id === id);
  if (!market) throw new BadRequest('Unknown market');
  return market;
}

/** Markets listed by id and separated by commas, each at most once. */
export function readMarkets(params: URLSearchParams, markets: Market[]): Market[] {
  const chosen = (params.get('markets') ?? '').split(',').map((text) => {
    const market = text ? markets.find((item) => item.id === Number(text)) : undefined;
    if (!market) throw new BadRequest('Unknown market');
    return market;
  });
  if (new Set(chosen).size < chosen.length) throw new BadRequest('Repeated market');
  return chosen;
}

function readMarketType(params: URLSearchParams): MarketType {
  const type = MARKET_TYPES.find((item) => item === params.get('type'));
  if (!type) throw new BadRequest('Unknown market type');
  return type;
}

/** One of the given venues, chosen by exchange and type. */
export function readVenue(params: URLSearchParams, venues: Venue[]): Venue {
  const type = readMarketType(params);
  const venue = venues.find(
    (item) => item.exchange === params.get('exchange') && item.type === type,
  );
  if (!venue) throw new BadRequest('Unknown venue');
  return venue;
}

/** The step must be offered for every market of the query. */
export function readLevelQuery(params: URLSearchParams, markets: Market[]): LevelQuery {
  const step = readNumber(params, 'step');
  if (!markets.every((market) => market.steps.includes(step))) throw new BadRequest('Unknown step');
  return {
    fromTs: readNumber(params, 'from'),
    toTs: readNumber(params, 'to'),
    step,
    xBps: readNumber(params, 'x'),
    horizonMs: readNumber(params, 'horizon'),
  };
}
