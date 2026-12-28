import { marksView, type CoinChooser, type Recorder, type Storage } from '@tapelog/engine';
import { parseLayout, type LayoutFile } from '../layout/index.ts';
import type { LevelReader } from '../levels/index.ts';
import { BadRequest } from './BadRequest.ts';
import { readLevelQuery, readMarket, readMarkets, readNumber, readVenue } from './params.ts';

const MAX_SERIES = 500;
const CHOSEN_BY_TURNOVER = 'USD-M tickers are chosen by turnover';

export interface Services {
  storage: Pick<Storage, 'series' | 'marks' | 'bars'>;
  levels: Pick<LevelReader, 'view' | 'detail'>;
  recorder: Pick<
    Recorder,
    'venues' | 'markets' | 'tickers' | 'add' | 'stop' | 'status' | 'offline'
  >;
  chooser: Pick<CoinChooser, 'view'>;
  layout: Pick<LayoutFile, 'read' | 'write'>;
}
/** `signal` aborts when the client stops waiting for the answer. `body` is the parsed JSON body of a PUT. */
export type Routes = Record<
  string,
  (params: URLSearchParams, signal: AbortSignal, body: unknown) => unknown
>;

/** API requests by method and path. */
export const createRoutes = ({ storage, levels, recorder, chooser, layout }: Services): Routes => {
  const marketOf = (params: URLSearchParams) => readMarket(params, recorder.markets());
  const venueOf = (params: URLSearchParams) => readVenue(params, recorder.venues());
  return {
    'GET /api/status': () => recorder.status(),

    'GET /api/venues': () => recorder.venues(),

    'GET /api/markets': () => recorder.markets(),

    'GET /api/tickers': (params) => recorder.tickers(venueOf(params)),

    'GET /api/coins': () => chooser.view(),

    'POST /api/markets': async (params) => {
      const venue = venueOf(params);
      if (venue.type === 'usdm') throw new BadRequest(CHOSEN_BY_TURNOVER);
      const market = await recorder.add(venue, params.get('symbol') ?? '');
      if (!market) throw new BadRequest('Unknown ticker');
      return market;
    },

    'DELETE /api/markets': (params) => {
      const { id, type } = marketOf(params);
      if (type === 'usdm') throw new BadRequest(CHOSEN_BY_TURNOVER);
      if (recorder.markets().length === 1)
        throw new BadRequest('The last ticker cannot be stopped');
      recorder.stop(id);
      return recorder.markets();
    },

    'GET /api/levels': (params, signal) => {
      const markets = readMarkets(params, recorder.markets());
      const offline = new Map(markets.map((market) => [market.id, recorder.offline(market.id)]));
      return levels.view(markets, readLevelQuery(params, markets), { offline, signal });
    },

    'GET /api/level': (params, signal) => {
      const market = marketOf(params);
      return levels.detail(
        market,
        readLevelQuery(params, [market]),
        readNumber(params, 'level'),
        signal,
      );
    },

    'GET /api/series': (params) => {
      const [from, to, minUsd] = ['from', 'to', 'minUsd'].map((name) =>
        readNumber(params, name),
      ) as [number, number, number];
      return storage.series.newest(marketOf(params).id, from, to, minUsd, MAX_SERIES);
    },

    'GET /api/marks': (params) => marksView(storage, marketOf(params).id),

    'POST /api/marks': (params) => {
      const { id: market } = marketOf(params);
      const direction = readNumber(params, 'direction');
      if (direction !== 1 && direction !== -1) throw new BadRequest('Invalid direction');
      const live = recorder.status().find((item) => item.market === market);
      if (!live?.connected || live.lastTs === null || live.price === null)
        throw new BadRequest('No live price');
      storage.marks.add({
        market,
        ts: Math.max(live.lastTs, Date.now()),
        price: live.price,
        direction,
      });
      return marksView(storage, market);
    },

    'DELETE /api/marks': (params) => {
      const { id: market } = marketOf(params);
      storage.marks.delete(readNumber(params, 'id'));
      return marksView(storage, market);
    },

    'GET /api/layout': () => layout.read(),

    'PUT /api/layout': (_, __, body) => {
      const parsed = parseLayout(body);
      if (!parsed) throw new BadRequest('Invalid layout');
      layout.write(parsed);
      return parsed;
    },
  };
};
