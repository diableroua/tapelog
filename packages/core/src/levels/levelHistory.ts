import type { Bar } from '../bars/types.ts';
import type { Tick } from '../series/index.ts';
import { ReactionTracker, type Reaction } from './ReactionTracker.ts';
import { VisitDetector, type Visit } from './VisitDetector.ts';

/**
 * All visits and the finished reactions among them. Each part is a stretch of time without missing data:
 * what price did between the parts is unknown, so nothing is carried over.
 */
export function levelHistory(
  parts: Iterable<Bar>[],
  step: number,
  xBps: number,
  horizonMs: number,
) {
  const visits: Visit[] = [];
  const reactions = new Map<Visit, Reaction<Visit>>();
  for (const bars of parts) {
    const detector = new VisitDetector(step);
    const tracker = new ReactionTracker<Visit>(step, xBps, horizonMs);
    const push = (tick: Tick) => {
      const visit = detector.push(tick);
      if (visit) {
        visits.push(visit);
        tracker.add(visit);
      }
      for (const reaction of tracker.push(tick)) reactions.set(reaction.visit, reaction);
    };
    // The order of high and low inside a second is unknown: a rising bar is read as open, low, high, close.
    // A plain loop rather than a generator of ticks: a week has millions of them.
    for (const { ts, open, high, low, close } of bars) {
      const isRising = close >= open;
      push({ ts, price: open });
      push({ ts, price: isRising ? low : high });
      push({ ts, price: isRising ? high : low });
      push({ ts, price: close });
    }
  }
  return { visits, reactions };
}
