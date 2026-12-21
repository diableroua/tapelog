import type { Recorder } from '../feed/index.ts';
import type { LevelReader } from '../levels/index.ts';
import { listMarks } from '../marks/index.ts';
import type { Storage } from '../storage/index.ts';
import { BadRequest } from './BadRequest.ts';
import { readLevelQuery, readMarket, readMarkets, readNumber, readVenue } from './params.ts';

const MAX_SERIES = 500;

export type Services = {
	storage: Pick<Storage, 'series' | 'marks' | 'bars'>;
	levels: Pick<LevelReader, 'view' | 'detail'>;
	recorder: Pick<Recorder, 'venues' | 'markets' | 'tickers' | 'add' | 'stop' | 'status'>;
};
export type Routes = Record<string, (params: URLSearchParams) => unknown>;

/** API requests by method and path. */
export const createRoutes = ({ storage, levels, recorder }: Services): Routes => {
	const marketOf = (params: URLSearchParams) => readMarket(params, recorder.markets());
	const venueOf = (params: URLSearchParams) => readVenue(params, recorder.venues());
	return {
		'GET /api/status': () => recorder.status(),

		'GET /api/venues': () => recorder.venues(),

		'GET /api/markets': () => recorder.markets(),

		'GET /api/tickers': (params) => recorder.tickers(venueOf(params)),

		'POST /api/markets': async (params) => {
			const market = await recorder.add(venueOf(params), params.get('symbol') ?? '');
			if (!market) throw new BadRequest('Unknown ticker');
			return market;
		},

		'DELETE /api/markets': (params) => {
			if (recorder.markets().length === 1) throw new BadRequest('The last ticker cannot be stopped');
			recorder.stop(marketOf(params).id);
			return recorder.markets();
		},

		'GET /api/levels': async (params) => {
			if (params.has('markets')) {
				const markets = readMarkets(params, recorder.markets());
				return levels.view(markets, readLevelQuery(params, markets));
			}
			// The rows of one market, for the interface until it shows several (stage 3, step S8)
			const market = marketOf(params);
			return (await levels.view([market], readLevelQuery(params, [market]))).columns[0]!.rows;
		},

		'GET /api/level': (params) => {
			const market = marketOf(params);
			return levels.detail(market, readLevelQuery(params, [market]), readNumber(params, 'level'));
		},

		'GET /api/series': (params) => {
			const [from, to, minUsd] = ['from', 'to', 'minUsd'].map((name) => readNumber(params, name)) as [
				number,
				number,
				number,
			];
			return storage.series.newest(marketOf(params).id, from, to, minUsd, MAX_SERIES);
		},

		'GET /api/marks': (params) => listMarks(storage, marketOf(params).id),

		'POST /api/marks': (params) => {
			const { id: market } = marketOf(params);
			const direction = readNumber(params, 'direction');
			if (direction !== 1 && direction !== -1) throw new BadRequest('Invalid direction');
			const live = recorder.status().find((item) => item.market === market);
			if (!live?.connected || live.lastTs === null || live.price === null) throw new BadRequest('No live price');
			storage.marks.add({ market, ts: Math.max(live.lastTs, Date.now()), price: live.price, direction });
			return listMarks(storage, market);
		},

		'DELETE /api/marks': (params) => {
			const { id: market } = marketOf(params);
			storage.marks.delete(readNumber(params, 'id'));
			return listMarks(storage, market);
		},
	};
};
