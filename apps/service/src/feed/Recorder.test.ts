import type { MarketType, Ticker } from '@tapelog/contracts';
import type { Exchange, StreamHandlers, TradePoint } from '@tapelog/exchanges';
import { expect, it, vi } from 'vitest';
import { openStorage } from '../storage/index.ts';
import { Recorder } from './Recorder.ts';

const ticker: Ticker = { symbol: 'SOLUSDC', base: 'SOL', contractSize: null, tickSize: 0.01, price: 60, volumeUsd: 1 };
const venue = (exchange: string, type: MarketType) => ({ exchange, type });

/** Exchanges named by `name:type`. Open streams and the stored trade each started after are kept by `name:type:symbol`. */
function setup(venues = ['Binance:usdm', 'Binance:spot', 'Binance:coinm'], storage = openStorage(':memory:')) {
	const streams = new Map<string, StreamHandlers>();
	const afters = new Map<string, TradePoint | undefined>();
	const exchangeOf = (key: string): Exchange => {
		const [name, type] = key.split(':') as [string, MarketType];
		return {
			name,
			type,
			listTickers: vi.fn(async () => [ticker]),
			openStream(instrument, handlers, after) {
				const stream = `${key}:${instrument.symbol}`;
				streams.set(stream, handlers);
				afters.set(stream, after);
				return () => void streams.delete(stream);
			},
			async *loadHole() {},
		};
	};
	const exchanges = venues.map(exchangeOf);
	return { streams, afters, exchanges, storage, recorder: new Recorder({ storage, exchanges }) };
}

it('records added tickers until they are stopped', async () => {
	const { streams, storage, exchanges, recorder } = setup();
	expect([...streams.keys()]).toEqual(['Binance:usdm:BTCUSDT', 'Binance:usdm:ETHUSDT']);

	const spotVenue = venue('Binance', 'spot');
	const [spot, again] = await Promise.all([recorder.add(spotVenue, 'SOLUSDC'), recorder.add(spotVenue, 'SOLUSDC')]);
	expect(spot).toMatchObject({
		id: 2,
		exchange: 'Binance',
		type: 'spot',
		base: 'SOL',
		baseStep: 0.01,
		steps: [0.01, 0.02, 0.05, 0.1, 0.2],
	});
	expect(again).toEqual(spot);
	const coinm = await recorder.add(venue('Binance', 'coinm'), 'SOLUSDC');
	expect(coinm!.id).toBe(3);
	expect(await recorder.add(spotVenue, 'NONE')).toBeUndefined();
	expect(exchanges[1]!.listTickers).toHaveBeenCalledTimes(1);

	streams.get('Binance:spot:SOLUSDC')!.onState(true);
	streams.get('Binance:spot:SOLUSDC')!.onTrade({ id: 1, ts: 1000, price: 60, qty: 1, side: 1 }, false);
	recorder.flush();
	const statusOf = (id: number) => recorder.status().find((item) => item.market === id);
	expect(statusOf(2)).toMatchObject({ connected: true, price: 60 });
	expect(statusOf(3)).toMatchObject({ connected: false, price: null });

	recorder.stop(2);
	expect(statusOf(2)).toBeUndefined();
	expect(streams.has('Binance:spot:SOLUSDC')).toBe(false);
	expect(storage.segments.list(2)).toHaveLength(1);
	expect(recorder.markets().map((market) => market.id)).toEqual([0, 1, 3]);
	expect(await recorder.add(spotVenue, 'SOLUSDC')).toEqual(spot);

	recorder.close();
	expect(streams.size).toBe(0);
	new Recorder({ storage, exchanges });
	expect(streams.size).toBe(4);
});

it('keeps exchanges of the same type apart', async () => {
	const { streams, exchanges, recorder } = setup(['Binance:usdm', 'Bybit:usdm', 'Bybit:spot']);
	expect(recorder.venues()).toEqual([venue('Binance', 'usdm'), venue('Bybit', 'usdm'), venue('Bybit', 'spot')]);

	const bybit = await recorder.add(venue('Bybit', 'usdm'), 'SOLUSDC');
	const binance = await recorder.add(venue('Binance', 'usdm'), 'SOLUSDC');
	expect(bybit).toMatchObject({ id: 2, exchange: 'Bybit', type: 'usdm' });
	expect(binance).toMatchObject({ id: 3, exchange: 'Binance', type: 'usdm' });
	expect(exchanges.map((exchange) => vi.mocked(exchange.listTickers).mock.calls.length)).toEqual([1, 1, 0]);
	expect(streams.has('Bybit:usdm:SOLUSDC') && streams.has('Binance:usdm:SOLUSDC')).toBe(true);

	streams.get('Bybit:usdm:SOLUSDC')!.onTrade({ id: 'x', ts: 1000, price: 61, qty: 1, side: 1 }, false);
	recorder.flush();
	const priceOf = (id: number) => recorder.status().find((item) => item.market === id)?.price;
	expect([priceOf(2), priceOf(3)]).toEqual([61, null]);
	await expect(recorder.tickers(venue('OKX', 'usdm'))).rejects.toThrow('OKX usdm is not connected');
});

const idle = (market: number) => ({ market, connected: false, lastTs: null, price: null, loadingTs: null, loaded: [] });

it('skips a stored ticker whose exchange is not connected', async () => {
	const storage = openStorage(':memory:');
	const { recorder: first } = setup(['Binance:usdm', 'Bybit:usdm'], storage);
	await first.add(venue('Bybit', 'usdm'), 'SOLUSDC');
	first.close();

	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	const { streams, recorder } = setup(['Bybit:usdm'], storage);
	expect(log.mock.calls.map(([text]) => text)).toEqual([
		'Binance usdm is not connected: BTCUSDT is not recorded',
		'Binance usdm is not connected: ETHUSDT is not recorded',
	]);
	log.mockRestore();
	expect([...streams.keys()]).toEqual(['Bybit:usdm:SOLUSDC']);
	expect(recorder.status()).toEqual([
		expect.objectContaining({ market: 2, connected: false, error: null }),
		{ ...idle(0), error: 'Binance usdm is not connected' },
		{ ...idle(1), error: 'Binance usdm is not connected' },
	]);
	expect(recorder.markets().map((market) => market.id)).toEqual([0, 1, 2]);
	recorder.stop(0);
	expect(recorder.status().map((item) => item.market)).toEqual([2, 1]);
});

it('asks for tickers again after a failure', async () => {
	const { exchanges, recorder } = setup();
	vi.mocked(exchanges[1]!.listTickers).mockRejectedValueOnce(new Error('no connection'));
	await expect(recorder.tickers(venue('Binance', 'spot'))).rejects.toThrow('no connection');
	expect(await recorder.tickers(venue('Binance', 'spot'))).toEqual([ticker]);
});

it('starts a stream after the last stored trade of its market', async () => {
	const { streams, afters, storage, recorder } = setup(['Bybit:usdm']);
	await recorder.add(venue('Bybit', 'usdm'), 'SOLUSDC');
	expect(afters.get('Bybit:usdm:SOLUSDC')).toBeUndefined();
	const stream = streams.get('Bybit:usdm:SOLUSDC')!;
	stream.onTrade({ id: 'x', ts: 1000, price: 61, qty: 1, side: 1 }, false);
	stream.onTrade({ id: 'y', ts: 2000, price: 61, qty: 1, side: 1 }, true);
	recorder.stop(2);

	await recorder.add(venue('Bybit', 'usdm'), 'SOLUSDC');
	expect(afters.get('Bybit:usdm:SOLUSDC')).toEqual({ id: 'y', ts: 2000 });
	recorder.close();
	const restarted = setup(['Bybit:usdm'], storage);
	expect(restarted.afters.get('Bybit:usdm:SOLUSDC')).toEqual({ id: 'y', ts: 2000 });
});
