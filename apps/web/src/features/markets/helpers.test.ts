import { expect, it } from 'vitest';
import type { Market, MarketType } from '../../api';
import { findTickers, marketOfType } from './helpers';

it('puts recorded tickers first, then matches from the start, then by volume', () => {
	const tickers = [
		['WBTCUSDT', 900],
		['BTCUSDC', 500],
		['BTCUSDT', 800],
		['BTCUSD1', 1000],
		['ETHUSDT', 9000],
	].map(([symbol, volumeUsd]) => ({ symbol, volumeUsd, tickSize: 1, price: 1, contractUsd: null })) as Parameters<
		typeof findTickers
	>[0];
	const found = findTickers(tickers, ['BTCUSDC'], ' btc');
	expect(found.map((option) => option.value)).toEqual(['BTCUSDC', 'BTCUSD1', 'BTCUSDT', 'WBTCUSDT']);
	expect(found[0]!.note).toBe('recording · 500 / 24h');
	expect(findTickers([], ['BTCUSDC'], '')).toEqual([{ value: 'BTCUSDC', note: 'recording' }]);
});

it('keeps the coin when the type changes', () => {
	const market = (type: MarketType, symbol: string) => ({ type, symbol }) as Market;
	const markets = [market('usdm', 'ETHUSDT'), market('coinm', 'BTCUSD_PERP'), market('coinm', 'ETHUSD_PERP')];
	expect(marketOfType(markets, 'coinm', markets[0]!)).toBe(markets[2]);
	expect(marketOfType(markets, 'coinm', market('spot', 'SOLUSDC'))).toBe(markets[1]);
	expect(marketOfType(markets, 'spot', markets[0]!)).toBeUndefined();
});
