import type { Market, MarketType, Ticker } from '../../api';
import { usd } from '../../lib';

const MAX_OPTIONS = 50;

/** Tickers containing the text: recorded ones first, then those starting with it, then by volume. */
export function findTickers(tickers: Ticker[], recorded: string[], text: string) {
	const query = text.trim().toUpperCase();
	const rank = ({ symbol }: Ticker) => (recorded.includes(symbol) ? 0 : symbol.startsWith(query) ? 1 : 2);
	return tickers
		.filter(({ symbol }) => symbol.includes(query))
		.sort((a, b) => rank(a) - rank(b) || b.volumeUsd - a.volumeUsd)
		.slice(0, MAX_OPTIONS)
		.map(({ symbol, volumeUsd }) => ({
			value: symbol,
			note: `${recorded.includes(symbol) ? 'recording · ' : ''}${usd(volumeUsd)} / 24h`,
		}));
}

/** What to show after the type was changed: the same coin if it is recorded, else any recorded ticker of the type. */
export function marketOfType(markets: Market[], type: MarketType, current: Market): Market | undefined {
	const coin = (symbol: string) => symbol.replace(/(USDT|USDC|FDUSD|USD1|USD)(_.*)?$/, '');
	const ofType = markets.filter((market) => market.type === type);
	return ofType.find((market) => coin(market.symbol) === coin(current.symbol)) ?? ofType[0];
}
