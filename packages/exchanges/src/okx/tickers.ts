import { readNumber, readPositive } from '../readNumber.ts';
import type { ListedTicker } from '../types.ts';

/** An item of public/instruments. ctVal is in ctValCcy, the coin. */
export interface RawInstrument {
  instId: string;
  state: string;
  settleCcy: string;
  ctType: string;
  ctVal: string;
  ctValCcy: string;
  tickSz: string;
}
/** An item of market/tickers. volCcy24h is in coins. */
export interface RawTicker {
  instId: string;
  last: string;
  volCcy24h: string;
}

/** Only swaps settled in USDT are offered. Others are settled in the coin, and pre-open ones do not trade yet. */
const isUsdtSwap = ({ state, settleCcy, ctType }: RawInstrument) =>
  state === 'live' && settleCcy === 'USDT' && ctType === 'linear';

export function toTickers(instruments: RawInstrument[], tickers: RawTicker[]): ListedTicker[] {
  const tickerOf = new Map(tickers.map((item) => [item.instId, item]));
  return instruments
    .filter(isUsdtSwap)
    .map(({ instId, ctVal, ctValCcy, tickSz }) => {
      const { last, volCcy24h } = tickerOf.get(instId) ?? {};
      const price = readPositive(last);
      const coins = readNumber(volCcy24h);
      return {
        symbol: instId,
        base: ctValCcy,
        contractSize: Number(ctVal),
        tickSize: readPositive(tickSz),
        price,
        volumeUsd: price === null || coins === null ? null : coins * price,
      };
    })
    .sort((a, b) => (b.volumeUsd ?? -1) - (a.volumeUsd ?? -1));
}
