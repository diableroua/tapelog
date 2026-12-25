import type { Instrument, MarketType } from '@tapelog/contracts';
import type { ArchiveFiles } from '../archive/ArchiveFiles.ts';
import type { Exchange, Hole, StreamHandlers, TradePoint } from '../types.ts';
import { openSocket } from '../openSocket.ts';
import { loadHole } from '../sequential/loadHole.ts';
import { passNew } from '../sequential/passNew.ts';
import { readArchiveDay } from './archive/readArchiveDay.ts';
import { ENDPOINTS } from './endpoints.ts';
import { BinanceRest, parseTrade, type RawTrade } from './rest.ts';
import { toTickers, type RawStats, type RawSymbol } from './tickers.ts';

/** One type of Binance market. Types share symbols, so each needs its own place for daily archives. */
export class BinanceExchange implements Exchange {
  readonly name = 'Binance';

  readonly type: MarketType;

  #archives: ArchiveFiles;

  #rest: BinanceRest;

  constructor(type: MarketType, archives: ArchiveFiles) {
    this.type = type;
    this.#archives = archives;
    this.#rest = new BinanceRest(ENDPOINTS[type].rest, ENDPOINTS[type].intervalMs);
  }

  async listTickers() {
    const [{ symbols }, stats] = await Promise.all([
      this.#rest.get<{ symbols: RawSymbol[] }>('exchangeInfo'),
      this.#rest.get<RawStats[]>('ticker/24hr'),
    ]);
    return toTickers(symbols, stats);
  }

  openStream(
    { symbol, contractSize }: Instrument,
    { onTrade, onState }: StreamHandlers,
    after?: TradePoint,
  ) {
    const { stream, heartbeat } = ENDPOINTS[this.type];
    const trades = `${symbol.toLowerCase()}@aggTrade`;
    const pass = passNew(onTrade, after);
    return openSocket(`${stream}?streams=${encodeURIComponent(trades)}/${heartbeat}`, {
      name: `Binance ${this.type} ${symbol}`,
      onState,
      onMessage: (text) => {
        const message = JSON.parse(text) as { stream: string; data: RawTrade };
        if (message.stream === trades) pass(parseTrade(message.data, contractSize));
      },
    });
  }

  loadHole(instrument: Instrument, hole: Hole) {
    const { restDepthMs, firstId } = ENDPOINTS[this.type];
    return loadHole(
      hole,
      {
        readDay: (day) => this.readDay(instrument, day),
        tradesFrom: (fromId) => this.#rest.trades(instrument, { fromId }),
        tradesSince: (startTime) => this.#rest.trades(instrument, { startTime }),
        restDepthMs,
        now: Date.now,
      },
      { name: this.name, isFirst: (trade) => trade.id === firstId },
    );
  }

  /** Trades of a closed UTC day, undefined when Binance has not published it. Research reads archives with it. */
  readDay(instrument: Instrument, day: string) {
    return readArchiveDay(this.#archives, ENDPOINTS[this.type].archive, instrument, day);
  }
}
