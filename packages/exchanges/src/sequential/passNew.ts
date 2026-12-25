import type { StreamHandlers, TradePoint } from '../types.ts';
import type { SequentialTrade } from './loadHole.ts';

/**
 * Live trades of an exchange with consecutive ids: passes on only trades after the last one, marking each that
 * follows it directly. `after` is the last stored trade, so a restart whose first trade follows it continues it.
 */
export function passNew(
  onTrade: StreamHandlers['onTrade'],
  after?: TradePoint,
): (trade: SequentialTrade) => void {
  let lastId = after && Number(after.id);
  return (trade) => {
    if (lastId !== undefined && trade.id <= lastId) return;
    const isNext = lastId !== undefined && trade.id === lastId + 1;
    lastId = trade.id;
    onTrade(trade, isNext);
  };
}
