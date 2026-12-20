import type { Market, MarketType, Ticker } from '../../api';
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

/** What to show after the type was changed: the same coin if it is recorded, else any recorded ticker of the type. */
export function marketOfType(markets: Market[], type: MarketType, current: Market): Market | undefined {
	const coin = (symbol: string) => symbol.replace(/(USDT|USDC|FDUSD|USD1|USD)(_.*)?$/, '');
	const ofType = markets.filter((market) => market.type === type);
	return ofType.find((market) => coin(market.symbol) === coin(current.symbol)) ?? ofType[0];
}
