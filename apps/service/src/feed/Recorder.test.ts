import type { Ticker } from '@tapelog/contracts';
import type { Exchange, StreamHandlers } from '@tapelog/exchanges';
import { expect, it, vi } from 'vitest';
import { openStorage } from '../storage/index.ts';
import { Recorder } from './Recorder.ts';

const ticker: Ticker = { symbol: 'SOLUSDC', contractUsd: null, tickSize: 0.01, price: 60, volumeUsd: 1 };

function setup() {
	const streams = new Map<string, StreamHandlers>();
	const exchangeOf = (type: string): Exchange => ({
		name: 'Test',
		listTickers: vi.fn(async () => [ticker]),
		openStream(instrument, handlers) {
			const key = `${type}:${instrument.symbol}`;
			streams.set(key, handlers);
			return () => void streams.delete(key);
		},
		async *loadHole() {},
		readDay: async () => undefined,
	});
	const exchanges = { spot: exchangeOf('spot'), usdm: exchangeOf('usdm'), coinm: exchangeOf('coinm') };
	const storage = openStorage(':memory:');
	return { streams, exchanges, storage, recorder: new Recorder({ storage, exchanges }) };
}

it('records added tickers until they are stopped', async () => {
	const { streams, storage, exchanges, recorder } = setup();
	expect([...streams.keys()]).toEqual(['usdm:BTCUSDT', 'usdm:ETHUSDT']);

	const [spot, again] = await Promise.all([recorder.add('spot', 'SOLUSDC'), recorder.add('spot', 'SOLUSDC')]);
	expect(spot).toMatchObject({
		id: 2,
		exchange: 'Test',
		type: 'spot',
		baseStep: 0.01,
		steps: [0.01, 0.02, 0.05, 0.1, 0.2],
	});
	expect(again).toEqual(spot);
	const coinm = await recorder.add('coinm', 'SOLUSDC');
	expect(coinm!.id).toBe(3);
	expect(await recorder.add('spot', 'NONE')).toBeUndefined();
	expect(exchanges.spot.listTickers).toHaveBeenCalledTimes(1);

	streams.get('spot:SOLUSDC')!.onState(true);
	streams.get('spot:SOLUSDC')!.onTrade({ id: 1, ts: 1000, price: 60, qty: 1, side: 1 }, false);
	recorder.flush();
	const statusOf = (id: number) => recorder.status().find((item) => item.market === id);
	expect(statusOf(2)).toMatchObject({ connected: true, price: 60 });
	expect(statusOf(3)).toMatchObject({ connected: false, price: null });

	recorder.stop(2);
	expect(statusOf(2)).toBeUndefined();
	expect(streams.has('spot:SOLUSDC')).toBe(false);
	expect(storage.segments.list(2)).toHaveLength(1);
	expect(recorder.markets().map((market) => market.id)).toEqual([0, 1, 3]);
	expect(await recorder.add('spot', 'SOLUSDC')).toEqual(spot);

	recorder.close();
	expect(streams.size).toBe(0);
	new Recorder({ storage, exchanges });
	expect(streams.size).toBe(4);
});

it('asks for tickers again after a failure', async () => {
	const { exchanges, recorder } = setup();
	vi.mocked(exchanges.spot.listTickers).mockRejectedValueOnce(new Error('no connection'));
	await expect(recorder.tickers('spot')).rejects.toThrow('no connection');
	expect(await recorder.tickers('spot')).toEqual([ticker]);
});
