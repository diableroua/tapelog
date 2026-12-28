import type { Trade } from '@tapelog/core';
import type { Exchange } from '@tapelog/exchanges';

/** Rounded so that 0.0000037162 * 1000 is 0.0037162, not 0.0037162000000000002. */
export const roundUnit = (value: number) => Number(value.toPrecision(12));

/** The exchange with its trades in another unit of the coin: prices times the scale, sizes divided by it. */
export function inUnit(exchange: Exchange, scale: number): Exchange {
  if (scale === 1) return exchange;
  const convert = (trade: Trade): Trade => ({
    ...trade,
    price: roundUnit(trade.price * scale),
    qty: roundUnit(trade.qty / scale),
  });
  return {
    name: exchange.name,
    type: exchange.type,
    listTickers: () => exchange.listTickers(),
    openStream: (instrument, handlers, after) =>
      exchange.openStream(
        instrument,
        { ...handlers, onTrade: (trade, isNext) => handlers.onTrade(convert(trade), isNext) },
        after,
      ),
    async *loadHole(instrument, hole) {
      for await (const trades of exchange.loadHole(instrument, hole)) yield trades.map(convert);
    },
  };
}
