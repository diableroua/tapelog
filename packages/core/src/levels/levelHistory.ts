import type { Bar } from '../bars/types.ts';
import type { Tick } from '../series/index.ts';
import { ReactionTracker, type Reaction } from './ReactionTracker.ts';
import { VisitDetector, type Visit } from './VisitDetector.ts';

/** The order of high and low inside a second is unknown: a rising bar is read as open, low, high, close. */
function* ticks(bars: Iterable<Bar>): Generator<Tick> {
	for (const { ts, open, high, low, close } of bars) {
		yield { ts, price: open };
		yield { ts, price: close >= open ? low : high };
		yield { ts, price: close >= open ? high : low };
		yield { ts, price: close };
	}
}

/**
 * All visits and the finished reactions among them. Each part is a stretch of time without missing data:
 * what price did between the parts is unknown, so nothing is carried over.
 */
export function levelHistory(parts: Iterable<Bar>[], step: number, xBps: number, horizonMs: number) {
	const visits: Visit[] = [];
	const reactions = new Map<Visit, Reaction<Visit>>();
	for (const bars of parts) {
		const detector = new VisitDetector(step);
		const tracker = new ReactionTracker<Visit>(xBps, horizonMs);
		for (const tick of ticks(bars)) {
			const visit = detector.push(tick);
			if (visit) {
				visits.push(visit);
				tracker.add(visit);
			}
			for (const reaction of tracker.push(tick)) reactions.set(reaction.visit, reaction);
		}
	}
	return { visits, reactions };
}
