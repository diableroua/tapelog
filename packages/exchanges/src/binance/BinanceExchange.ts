import type { Instrument } from '@tapelog/contracts';
import type { ArchiveFiles } from '../archive/ArchiveFiles.ts';
import type { Exchange, Hole, StreamHandlers, TradePoint } from '../types.ts';
import { openSocket } from '../openSocket.ts';
import { loadHole } from '../sequential/loadHole.ts';
import { passNew } from '../sequential/passNew.ts';
import { readArchiveDay } from './archive/readArchiveDay.ts';
import { ENDPOINTS } from './endpoints.ts';
import { BinanceRest, parseTrade, type RawTrade } from './rest.ts';
import { toTickers, type RawStats, type RawSymbol } from './tickers.ts';

/** Binance USD-M. */
export class BinanceExchange implements Exchange {
  readonly name = 'Binance';

  readonly type = 'usdm';

  #archives: ArchiveFiles;

  #rest = new BinanceRest(ENDPOINTS.rest, ENDPOINTS.intervalMs);

  constructor(archives: ArchiveFiles) {
    this.#archives = archives;
  }

  async listTickers() {
    const [{ symbols }, stats] = await Promise.all([
      this.#rest.get<{ symbols: RawSymbol[] }>('exchangeInfo'),
      this.#rest.get<RawStats[]>('ticker/24hr'),
    ]);
    return toTickers(symbols, stats);
  }

  openStream({ symbol }: Instrument, { onTrade, onState }: StreamHandlers, after?: TradePoint) {
    const { stream, heartbeat } = ENDPOINTS;
    const trades = `${symbol.toLowerCase()}@aggTrade`;
    const pass = passNew(onTrade, after);
    return openSocket(`${stream}?streams=${encodeURIComponent(trades)}/${heartbeat}`, {
      name: `Binance ${this.type} ${symbol}`,
      onState,
      onMessage: (text) => {
        const message = JSON.parse(text) as { stream: string; data: RawTrade };
        if (message.stream === trades) pass(parseTrade(message.data));
      },
    });
  }

  loadHole(instrument: Instrument, hole: Hole) {
    return loadHole(hole, (fromId) => this.#rest.tradesFrom(instrument, fromId));
  }

  /** Trades of a closed UTC day, undefined when Binance has not published it. Research reads archives with it. */
  readDay(instrument: Instrument, day: string) {
    return readArchiveDay(this.#archives, ENDPOINTS.archive, instrument, day);
  }
}
