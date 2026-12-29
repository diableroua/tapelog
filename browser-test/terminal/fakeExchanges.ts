/* eslint-disable max-classes-per-file -- they take the place of a package with a class for each exchange */
import type { Ticker } from '../../packages/contracts/src/index.ts';
import type { Trade } from '../../packages/core/src/index.ts';
// The service tells a limit of an exchange by this class.
import { HistoryLimit } from '../../packages/exchanges/src/HistoryLimit.ts';
import type { Exchange, StreamHandlers } from '../../packages/exchanges/src/types.ts';

export { HistoryLimit };

/** The exchange numbers its trades itself. */
export type NewTrade = Omit<Trade, 'id'>;
export interface History {
  /** Trades of BTCUSDT. Between two parts the connection was lost, and the trades with it. */
  parts: NewTrade[][];
}

const bitcoin: Ticker = {
  symbol: 'BTCUSDT',
  base: 'BTC',
  contractSize: null,
  tickSize: 0.1,
  price: 100_000,
  volumeUsd: 200_000_000,
  isCrypto: true,
};
/** What the other exchanges list, so that their lists are not empty. Binance does not have this coin. */
const unknown: Ticker = {
  symbol: 'OTHERUSDT',
  base: 'OTHER',
  contractSize: null,
  tickSize: 0.1,
  price: 100,
  volumeUsd: 1,
};
let stream: StreamHandlers | undefined;
let lastId = 0;

/** Sends trades of BTCUSDT to the service. `isNext` is false when trades before them were lost. */
export function send(trades: NewTrade[], isNext = true) {
  trades.forEach((trade, i) => {
    lastId++;
    stream!.onTrade({ ...trade, id: lastId }, isNext || i > 0);
  });
}

/** An exchange that is always connected and has no trades. It offers one USD-M ticker, whose coin is not recorded. */
class QuietExchange implements Exchange {
  readonly name: string;

  readonly type = 'usdm';

  constructor(name: string) {
    this.name = name;
  }

  async listTickers(): Promise<Ticker[]> {
    return [unknown];
  }

  openStream(_: unknown, handlers: StreamHandlers) {
    handlers.onState(true);
    return () => {};
  }

  async *loadHole(..._: Parameters<Exchange['loadHole']>): AsyncGenerator<Trade[]> {
    // no trades
  }
}

// The names are those of the real connectors, whose place these take.

/** Lists BTCUSDT, whose trades come from `send`. What was lost stays so. */
export class BinanceExchange extends QuietExchange implements Exchange {
  constructor() {
    super('Binance');
  }

  override async listTickers() {
    return [bitcoin];
  }

  override openStream(...[instrument, handlers]: Parameters<Exchange['openStream']>) {
    if (instrument.symbol === bitcoin.symbol) stream = handlers;
    return super.openStream(instrument, handlers);
  }

  override async *loadHole(...args: Parameters<Exchange['loadHole']>) {
    yield* super.loadHole(...args);
    throw new HistoryLimit('The trades are lost', { limit: 'the trades are lost' });
  }
}

export class OkxExchange extends QuietExchange {
  constructor() {
    super('OKX');
  }
}

export class BybitExchange extends QuietExchange {
  constructor() {
    super('Bybit');
  }
}

export class HyperliquidExchange extends QuietExchange {
  constructor() {
    super('Hyperliquid');
  }
}
