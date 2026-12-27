import type { Instrument } from '@tapelog/contracts';
import { openSocket } from '../openSocket.ts';
import { loadHole } from '../sequential/loadHole.ts';
import { passNew } from '../sequential/passNew.ts';
import type { Exchange, Hole, StreamHandlers, TradePoint } from '../types.ts';
import { OkxRest } from './rest.ts';
import { toTickers, type RawInstrument, type RawTicker } from './tickers.ts';
import { contractOf, parseTrade, type RawTrade } from './trades.ts';

/** trades-all sends every fill; the public `trades` channel merges them. Checked on 2026-12-21. */
const STREAM = 'wss://ws.okx.com:443/ws/v5/business';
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

  #rest = new OkxRest();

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

  loadHole(instrument: Instrument, hole: Hole) {
    const contract = contractOf(instrument);
    return loadHole(hole, (id) => this.#rest.tradesFrom(instrument.symbol, contract, id));
  }
}
