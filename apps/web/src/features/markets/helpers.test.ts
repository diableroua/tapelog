import { expect, it } from 'vitest';
import type { Market, MarketType, Venue } from '../../api';
import { exchangesOf, findTickers, marketOfVenue, venueOfType } from './helpers';

it('puts recorded tickers first, then matches from the start, then by volume', () => {
	const tickers = [
		['WBTCUSDT', 900],
		['BTCUSDC', 500],
		['BTCUSDT', 800],
		['BTCUSD1', 1000],
		['ETHUSDT', 9000],
	].map(([symbol, volumeUsd]) => ({ symbol, volumeUsd, tickSize: 1, price: 1, contractSize: null })) as Parameters<
		typeof findTickers
	>[0];
	const found = findTickers(tickers, ['BTCUSDC'], ' btc');
	expect(found.map((option) => option.value)).toEqual(['BTCUSDC', 'BTCUSD1', 'BTCUSDT', 'WBTCUSDT']);
	expect(found[0]!.note).toBe('recording · 500 / 24h');
	expect(findTickers([], ['BTCUSDC'], '')).toEqual([{ value: 'BTCUSDC', note: 'recording' }]);
});

const venue = (exchange: string, type: MarketType): Venue => ({ exchange, type });

it('keeps the coin when the venue changes', () => {
	const market = (exchange: string, type: MarketType, base: string) => ({ exchange, type, base }) as Market;
	const markets = [
		market('Binance', 'usdm', 'ETH'),
		market('Binance', 'coinm', 'BTC'),
		market('Binance', 'coinm', 'ETH'),
		market('OKX', 'usdm', 'BTC'),
		market('OKX', 'usdm', 'ETH'),
	];
	expect(marketOfVenue(markets, venue('Binance', 'coinm'), markets[0]!)).toBe(markets[2]);
	expect(marketOfVenue(markets, venue('Binance', 'coinm'), market('Binance', 'spot', 'SOL'))).toBe(markets[1]);
	expect(marketOfVenue(markets, venue('OKX', 'usdm'), markets[2]!)).toBe(markets[4]);
	expect(marketOfVenue(markets, venue('Binance', 'spot'), markets[0]!)).toBeUndefined();
});

it('keeps the exchange when the type changes, if it offers the type', () => {
	const venues = [venue('Binance', 'usdm'), venue('OKX', 'usdm'), venue('Binance', 'spot'), venue('OKX', 'spot')];
	expect(venueOfType(venues, 'spot', 'OKX')).toEqual(venue('OKX', 'spot'));
	expect(venueOfType(venues, 'spot', 'Bybit')).toEqual(venue('Binance', 'spot'));
	expect(venueOfType(venues, 'coinm', 'OKX')).toEqual(venue('OKX', 'coinm'));
});

it('offers the exchanges of the type and the current one', () => {
	const venues = [venue('Binance', 'usdm'), venue('OKX', 'usdm'), venue('Binance', 'spot')];
	expect(exchangesOf(venues, venue('OKX', 'usdm'))).toEqual(['Binance', 'OKX']);
	expect(exchangesOf(venues, venue('Bybit', 'usdm'))).toEqual(['Bybit', 'Binance', 'OKX']);
	expect(exchangesOf([], venue('Binance', 'spot'))).toEqual(['Binance']);
});
