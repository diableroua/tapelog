import type { Instrument } from '@tapelog/contracts';
import { DAY, HOUR } from '@tapelog/core';
import type { ArchiveFiles } from '../archive/ArchiveFiles.ts';
import { openSocket } from '../openSocket.ts';
import { loadHole, type SequentialTrade } from '../sequential/loadHole.ts';
import { passNew } from '../sequential/passNew.ts';
import type { Exchange, Hole, StreamHandlers, TradePoint } from '../types.ts';
import { readArchiveDay } from './archive.ts';
import { OkxRest } from './rest.ts';
import { toTickers, type RawInstrument, type RawTicker } from './tickers.ts';
import { contractOf, parseTrade, type RawTrade } from './trades.ts';

/** trades-all sends every fill; the public `trades` channel merges them. Checked on 2026-12-21. */
const STREAM = 'wss://ws.okx.com:443/ws/v5/business';
/** Archive days are UTC+8 days, so they start at 16:00 UTC of the day before. */
const DAY_OFFSET_MS = -8 * HOUR;
/** history-trades had trades 88 days back and none 90 days back on 2026-12-21. */
const REST_DEPTH_MS = 85 * DAY;

/** OKX numbers the trades of an instrument from 1. */
const isFirstTrade = (trade: SequentialTrade) => trade.id === 1;

interface Message {
  event?: string;
  code?: string;
  msg?: string;
  data?: RawTrade[];
}

/** The pong is plain text. */
const parse = (text: string): Message => (text === 'pong' ? {} : (JSON.parse(text) as Message));

/** OKX swaps settled in USDT. */
export class OkxExchange implements Exchange {
  readonly name = 'OKX';

  readonly type = 'usdm';

  #archives: ArchiveFiles;

  #rest = new OkxRest();

  #listedTs = new Map<string, number | undefined>();

  constructor(archives: ArchiveFiles) {
    this.#archives = archives;
  }

  async listTickers() {
    const [instruments, tickers] = await Promise.all([
      this.#rest.get<RawInstrument[]>('public/instruments', { instType: 'SWAP' }),
      this.#rest.get<RawTicker[]>('market/tickers', { instType: 'SWAP' }),
    ]);
    return toTickers(instruments, tickers);
  }

  openStream(instrument: Instrument, { onTrade, onState }: StreamHandlers, after?: TradePoint) {
    const contract = contractOf(instrument);
    const args = [{ channel: 'trades-all', instId: instrument.symbol }];
    const pass = passNew(onTrade, after);
    return openSocket(STREAM, {
      name: `OKX ${instrument.symbol}`,
      onState,
      ping: 'ping',
      onOpen: (send) => send(JSON.stringify({ op: 'subscribe', args })),
      isSubscribed: (text) => parse(text).event === 'subscribe',
      onMessage: (text) => {
        // The subscription ack and notices have no data. An error, a failed subscription too, restarts the socket.
        const { event, code, msg, data = [] } = parse(text);
        if (event === 'error') throw new Error(`OKX ${instrument.symbol}: ${code} ${msg}`);
        for (const raw of data) pass(parseTrade(raw, contract));
      },
    });
  }

  async *loadHole(instrument: Instrument, hole: Hole) {
    const { symbol } = instrument;
    const contract = contractOf(instrument);
    const sources = {
      readDay: (day: string) => readArchiveDay(this.#archives, symbol, contract, day),
      tradesFrom: (id: number) => this.#rest.tradesFrom(symbol, contract, id),
      tradesSince: (ts: number) => this.#rest.tradesSince(symbol, contract, ts),
      restDepthMs: REST_DEPTH_MS,
      now: Date.now,
    };
    const options = {
      name: this.name,
      dayOffsetMs: DAY_OFFSET_MS,
      listedTs: await this.#listingTime(symbol),
      isFirst: isFirstTrade,
    };
    yield* loadHole(hole, sources, options);
  }

  /** Spares requests for archive days before the listing. */
  async #listingTime(instId: string) {
    if (!this.#listedTs.has(instId)) {
      const [item] = await this.#rest.get<RawInstrument[]>('public/instruments', {
        instType: 'SWAP',
        instId,
      });
      this.#listedTs.set(instId, item && Number(item.listTime));
    }
    return this.#listedTs.get(instId);
  }
}
