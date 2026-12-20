import type { Status } from '@tapelog/contracts';
import type { LevelReader } from '../levels/index.ts';
import { listMarks } from '../marks/index.ts';
import type { Storage } from '../storage/index.ts';
import { BadRequest } from './BadRequest.ts';
import { readLevelQuery, readMarket, readNumber } from './params.ts';

const MAX_SERIES = 500;

export type Services = {
	storage: Pick<Storage, 'series' | 'marks' | 'bars'>;
	levels: Pick<LevelReader, 'rows' | 'detail'>;
	status: () => Status[];
};
export type Routes = Record<string, (params: URLSearchParams) => unknown>;

/** API requests by method and path. */
export const createRoutes = ({ storage, levels, status }: Services): Routes => ({
	'GET /api/status': status,

	'GET /api/levels': (params) => {
		const market = readMarket(params);
		return levels.rows(market, readLevelQuery(params, market));
	},

	'GET /api/level': (params) => {
		const market = readMarket(params);
		return levels.detail(market, readLevelQuery(params, market), readNumber(params, 'level'));
	},

	'GET /api/series': (params) => {
		const [from, to, minUsd] = ['from', 'to', 'minUsd'].map((name) => readNumber(params, name)) as [
			number,
			number,
			number,
		];
		return storage.series.newest(readMarket(params).id, from, to, minUsd, MAX_SERIES);
	},

	'GET /api/marks': (params) => listMarks(storage, readMarket(params).id),

	'POST /api/marks': (params) => {
		const { id: market } = readMarket(params);
		const direction = readNumber(params, 'direction');
		if (direction !== 1 && direction !== -1) throw new BadRequest('Invalid direction');
		const live = status().find((item) => item.market === market);
		if (!live?.connected || live.lastTs === null || live.price === null) throw new BadRequest('No live price');
		storage.marks.add({ market, ts: live.lastTs, price: live.price, direction });
		return listMarks(storage, market);
	},

	'DELETE /api/marks': (params) => {
		const { id: market } = readMarket(params);
		storage.marks.delete(readNumber(params, 'id'));
		return listMarks(storage, market);
	},
});
