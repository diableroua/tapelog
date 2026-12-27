import { DAY, SECOND, type Bar } from '@tapelog/core';
import type { Segment, Storage } from '../storage/index.ts';
import { RECENT_MS } from './types.ts';

type Reader = Pick<Storage, 'bars' | 'segments'>;

/**
 * Bars of a market from fromTs to the latest stored second, read when the market had these segments, and the
 * period starts asked for recently.
 */
interface Entry {
  fromTs: number;
  segments: Segment[];
  bars: Bar[];
  starts: { fromTs: number; askedAt: number }[];
}

/** Later than any stored second. */
const END = Number.MAX_SAFE_INTEGER;

/** The longest period kept: a week, the longest one offered, is about 100 MB of bars for a busy market. */
const MAX_KEPT_MS = 8 * DAY;

/**
 * Bars one cache keeps: four busy markets for a week and a day, so one screen of four on a week never makes even a
 * single worker read again. About 450 MB at most, reached only by four markets trading every second.
 */
const MAX_KEPT_BARS = (4 * MAX_KEPT_MS) / SECOND;

/** [start, end) of each segment inside the period: a segment covers from the second of its start to its end. */
function spans(segments: Segment[], fromTs: number, toTs: number): [number, number][] {
  let nextTs = fromTs;
  return segments.map((segment) => {
    const start = Math.max(nextTs, segment.fromTs - (segment.fromTs % SECOND));
    const end = Math.min(toTs, segment.toTs + 1);
    nextTs = Math.max(nextTs, end);
    return [start, end];
  });
}

/** Index of the first bar at or after ts. */
function indexOf(bars: Bar[], ts: number): number {
  let low = 0;
  let high = bars.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (bars[middle]!.ts < ts) low = middle + 1;
    else high = middle;
  }
  return low;
}

/**
 * Only the end of the last segment moved, or old data was deleted: segments at the beginning are gone and the first
 * one left starts later. One that starts earlier was joined to those before it. A segment before the last must keep
 * its lastId too: a hole commit can add trades to its last millisecond, changing its last bar but not its toTs.
 */
function isExtension(old: Segment[], segments: Segment[]): boolean {
  const deleted = old.length - segments.length;
  if (deleted < 0) return false;
  return segments.every((segment, i) => {
    const before = old[deleted + i]!;
    const isStartKept =
      segment.fromTs === before.fromTs || (i === 0 && segment.fromTs > before.fromTs);
    const isSame = segment.id === before.id && isStartKept;
    const isUnchanged = segment.toTs === before.toTs && segment.lastId === before.lastId;
    return isSame && (isUnchanged || i === segments.length - 1);
  });
}

/**
 * Keeps the bars of each market between queries, so a polled period reads only its newest seconds.
 * Only periods up to a week or so that reach the latest data are kept, as those are polled; others are read directly.
 * Bars from the earliest start asked for within RECENT_MS stay, so that a day and a week polled on the same market
 * do not make each other read the week again. Past MAX_KEPT_BARS, the market asked for least recently is forgotten.
 *
 * Stored bars change in three ways. Live trades extend the last segment and update its last second.
 * Deleting old data cuts the segments first: bars kept from before their start are not given out.
 * Anything else, such as a filled hole, adds or joins segments in the same transaction as its bars:
 * then the segment list differs and the market is read again.
 */
export class BarCache {
  #storage: Reader;

  /** From the market asked for least recently. */
  #entries = new Map<number, Entry>();

  #maxBars: number;

  constructor(storage: Reader, maxBars = MAX_KEPT_BARS) {
    this.#storage = storage;
    this.#maxBars = maxBars;
  }

  /** Bars of the period, split where data is missing. */
  parts(market: number, fromTs: number, toTs: number): Bar[][] {
    const segments = this.#storage.segments.list(market);
    const dataEndTs = segments.at(-1)?.toTs ?? END;
    const isKept = toTs > dataEndTs && dataEndTs - fromTs <= MAX_KEPT_MS;
    const bars = isKept
      ? this.#latest(market, segments, fromTs)
      : this.#storage.bars.range(market, fromTs, toTs);
    return spans(segments, fromTs, toTs).map(([start, end]) =>
      bars.slice(indexOf(bars, start), indexOf(bars, end)),
    );
  }

  /** Forgets the other markets. */
  keepOnly(markets: number[]) {
    for (const market of this.#entries.keys())
      if (!markets.includes(market)) this.#entries.delete(market);
  }

  #latest(market: number, segments: Segment[], fromTs: number): Bar[] {
    const now = Date.now();
    const old = this.#entries.get(market);
    this.#entries.delete(market); // set again as the latest asked
    const starts = [
      ...(old?.starts ?? []).filter(({ askedAt }) => now - askedAt <= RECENT_MS),
      { fromTs, askedAt: now },
    ];
    const keptTs = Math.min(...starts.map((start) => start.fromTs));
    let entry: Entry;
    if (!old || keptTs < old.fromTs || !isExtension(old.segments, segments)) {
      entry = {
        fromTs: keptTs,
        segments,
        bars: this.#storage.bars.range(market, keptTs, END),
        starts,
      };
    } else {
      entry = old;
      const { bars } = entry;
      bars.splice(0, indexOf(bars, keptTs));
      // The last stored second may have got more trades since: read it again with the new ones.
      const lastTs = bars.at(-1)?.ts ?? keptTs;
      bars.splice(indexOf(bars, lastTs));
      for (const bar of this.#storage.bars.range(market, lastTs, END)) bars.push(bar);
      Object.assign(entry, { fromTs: keptTs, segments, starts });
    }
    this.#entries.set(market, entry);
    this.#fitBudget();
    return entry.bars;
  }

  /** Forgets the markets asked for least recently while the bars are over the budget, but the latest one. */
  #fitBudget() {
    let count = 0;
    for (const { bars } of this.#entries.values()) count += bars.length;
    for (const [market, { bars }] of this.#entries) {
      if (count <= this.#maxBars || this.#entries.size === 1) return;
      this.#entries.delete(market);
      count -= bars.length;
    }
  }
}
