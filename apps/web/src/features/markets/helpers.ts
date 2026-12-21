import type { Market, MarketType, Ticker, Venue } from '../../api';
import { usd } from '../../lib';

const MAX_OPTIONS = 50;

/**
 * Tickers containing the text: recorded ones first, then those starting with it, then by volume.
 * Recorded ones are offered even when the exchange does not list them or does not answer.
 */
export function findTickers(tickers: Pick<Ticker, 'symbol' | 'volumeUsd'>[], recorded: string[], text: string) {
	const query = text.trim().toUpperCase();
	const listed = new Set(tickers.map(({ symbol }) => symbol));
	const unlisted = recorded.filter((symbol) => !listed.has(symbol)).map((symbol) => ({ symbol, volumeUsd: null }));
	const rank = (symbol: string) => (recorded.includes(symbol) ? 0 : symbol.startsWith(query) ? 1 : 2);
	return [...tickers, ...unlisted]
		.filter(({ symbol }) => symbol.includes(query))
		.sort((a, b) => rank(a.symbol) - rank(b.symbol) || (b.volumeUsd ?? 0) - (a.volumeUsd ?? 0))
		.slice(0, MAX_OPTIONS)
		.map(({ symbol, volumeUsd }) => ({
			value: symbol,
			note: [recorded.includes(symbol) && 'recording', volumeUsd !== null && `${usd(volumeUsd)} / 24h`]
				.filter(Boolean)
				.join(' · '),
		}));
}

/** Whether the market is traded on that exchange and type. */
export const isOfVenue = (market: Market, { exchange, type }: Venue) =>
	market.exchange === exchange && market.type === type;

/** What to show after the venue was changed: the same coin if it is recorded there, else any ticker recorded there. */
export function marketOfVenue(markets: Market[], venue: Venue, current: Market): Market | undefined {
	const recorded = markets.filter((market) => isOfVenue(market, venue));
	return recorded.find((market) => market.base === current.base) ?? recorded[0];
}

/** After the type was changed: the same exchange if it offers the type, else the first exchange that does. */
export function venueOfType(venues: Venue[], type: MarketType, exchange: string): Venue {
	const ofType = venues.filter((venue) => venue.type === type);
	return ofType.find((venue) => venue.exchange === exchange) ?? ofType[0] ?? { exchange, type };
}

/** Exchanges offering the type of the venue. The venue's own exchange is kept even when it is not connected. */
export function exchangesOf(venues: Venue[], { exchange, type }: Venue): string[] {
	const names = venues.filter((venue) => venue.type === type).map((venue) => venue.exchange);
	return names.includes(exchange) ? names : [exchange, ...names];
}
