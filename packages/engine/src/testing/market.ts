import type { Market } from '@tapelog/contracts';

/** Id 0 also belongs to this ticker in every new database. */
export const market: Market = {
  id: 0,
  exchange: 'Binance',
  type: 'usdm',
  symbol: 'BTCUSDT',
  base: 'BTC',
  contractSize: null,
  scale: 1,
  tickSize: 0.1,
  baseStep: 10,
  steps: [10, 20, 50, 100, 200],
};
