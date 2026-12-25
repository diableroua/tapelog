import { useState } from 'react';
import { statusOf } from '../../api';
import { useLive } from '../../hooks';
import { reactionOf, reactionOptions, smallestReaction } from './helpers';

/**
 * The reaction size in use and those offered at the step. The price is read only as the smallest size that fits, so
 * a price tick redraws nothing. It is the price of the first market that has one: the markets show one coin, and the
 * service applies the limit at the exact price of each entry anyway.
 */
export function useReaction(markets: number[], step: number | undefined, saved: number) {
  const key = `${markets[0]}:${step}`;
  const [last, setLast] = useState<{ key: string; smallest: number | null | undefined }>({
    key,
    smallest: undefined,
  });
  const previous = last.key === key ? last.smallest : undefined;
  const smallest = useLive((live) => {
    if (step === undefined || !live.status.length) return previous;
    const price = markets
      .map((id) => statusOf(live, id)?.price ?? null)
      .find((value) => value !== null);
    return smallestReaction(step, price ?? null, previous);
  });
  // Set while drawing, so React draws this component once more, before its children. The answer for its own result is
  // the same, so it ends there.
  if (last.key !== key || last.smallest !== smallest) setLast({ key, smallest });
  const options = reactionOptions(smallest, saved);
  /** Not ready until the service reports its markets, a moment after the page opens. */
  return { xBps: reactionOf(options, saved), options, isReady: smallest !== undefined };
}
