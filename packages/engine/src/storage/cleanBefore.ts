import { HOUR, MINUTE } from '@tapelog/core';
import type { Storage } from './Storage.ts';

/** Rows deleted in one transaction: live trades of every market wait for it. */
const PORTION_MS = HOUR;

type Stores = Pick<Storage, 'segments' | 'bars' | 'series' | 'ranks' | 'transaction'>;

/**
 * Deletes what is stored of a market before `ts`, rounded down to a whole minute as cells are counted by minute.
 * It stops after each portion, so that the caller can let live trades in. The segments are cut first, then `onCut`
 * is called if they changed: a cleaning that is not finished leaves only rows outside them, and the next one,
 * which begins at the first row left, deletes those.
 */
export function* cleanBefore(
  { segments, bars, series, ranks, transaction }: Stores,
  market: number,
  ts: number,
  onCut: () => void,
): Generator<void> {
  const cutTs = ts - (ts % MINUTE);
  if (segments.cutBefore(market, cutTs)) onCut();
  const firstTs = () =>
    Math.min(...[bars, series, ranks].map((store) => store.firstTs(market) ?? Infinity));
  for (let fromTs = firstTs(); fromTs < cutTs; fromTs = firstTs()) {
    const toTs = Math.min(fromTs + PORTION_MS, cutTs);
    transaction(() => {
      bars.deleteRange(market, fromTs, toTs);
      series.deleteRange(market, fromTs, toTs);
      ranks.deleteBefore(market, toTs);
    });
    yield;
  }
}
