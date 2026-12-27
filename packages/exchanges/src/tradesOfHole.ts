import type { Trade } from '@tapelog/core';
import type { Hole } from './types.ts';

/**
 * The trades of a hole on an exchange whose ids are not ordered, from its list of latest trades, oldest first, or
 * undefined when the list does not reach back to the trade before the hole. Several trades can share a millisecond,
 * and those in the oldest one may be cut off, so both ends are found by id. Throws when the list lacks the trade
 * after the hole, or the one before it though it reaches back past its time: such an answer is wrong, and the next
 * one may have the trades. `name` is the exchange, for the error.
 */
export function tradesOfHole(
  latest: Trade[],
  { after, before }: Hole,
  name: string,
): Trade[] | undefined {
  const afterAt = latest.findIndex((trade) => trade.id === after.id);
  if (afterAt < 0) {
    if (latest.length && latest[0]!.ts < after.ts)
      throw new Error(`${name} has no trade ${after.id} before the hole`);
    return undefined;
  }
  const following = latest.slice(afterAt + 1);
  const length = following.findIndex((trade) => trade.id === before.id);
  if (length < 0) throw new Error(`${name} has no trade ${before.id} after the hole`);
  return following.slice(0, length);
}
