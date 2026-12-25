import { setImmediate } from 'node:timers/promises';
import type { Market } from '@tapelog/contracts';
import type { Exchange } from '@tapelog/exchanges';
import type { Segment, Storage } from '../storage/index.ts';
import { findHoles, type FoundHole } from './findHole.ts';
import { HoleWriter } from './HoleWriter.ts';

interface Options {
  storage: Storage;
  market: Market;
  exchange: Exchange;
  signal: AbortSignal;
  /** Called at once after trades of a hole were stored, even when its loading failed later. Must not throw. */
  onWritten: () => void;
  /** Called after every change of the segment list or of a segment, before onWritten. Must not throw. */
  onSegments: () => void;
}
/** `hasSaved`: some trades of the hole were stored before it failed. `isSaving`: storing them failed. */
export interface HoleFailure {
  hole: FoundHole;
  error: unknown;
  hasSaved: boolean;
  isSaving: boolean;
}

/** Stored data could not be saved: unlike a short hole the exchange cannot fill, this is an error. */
class SaveError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
  }
}

function saving<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    throw new SaveError(error);
  }
}

/** Fills holes in stored data from the exchange, oldest first. */
export class HistoryLoader {
  #storage: Storage;

  #market: Market;

  #exchange: Exchange;

  #signal: AbortSignal;

  #loadingTs: number | null = null;

  #onWritten: () => void;

  #onSegments: () => void;

  /** After the signal nothing more is saved, and fillHoles throws. */
  constructor({ storage, market, exchange, signal, onWritten, onSegments }: Options) {
    this.#onWritten = onWritten;
    this.#onSegments = onSegments;
    this.#storage = storage;
    this.#market = market;
    this.#exchange = exchange;
    this.#signal = signal;
  }

  /** Time reached, null when nothing is loading. */
  get loadingTs() {
    return this.#loadingTs;
  }

  /** Holes still to fill since startTs, oldest first, but those skipped. */
  holes(startTs: number, skipped?: Set<Segment['firstId']>): FoundHole[] {
    const { id } = this.#market;
    const rankedTs = this.#storage.ranks.lastRankedTs(id);
    return findHoles(this.#storage.segments.list(id), { startTs, rankedTs, skipped });
  }

  /** The earliest hole still to fill, but those skipped. */
  findHole(startTs: number, skipped?: Set<Segment['firstId']>): FoundHole | undefined {
    return this.holes(startTs, skipped)[0];
  }

  /**
   * Tries every hole once. A hole that cannot be filled does not stop the others. Returns those that failed.
   * `isWaitedFor` tells the holes that series wait for: after one of them fails, later holes are stored unranked.
   */
  async fillHoles(
    startTs: number,
    isWaitedFor: (hole: FoundHole) => boolean,
  ): Promise<HoleFailure[]> {
    const failures: HoleFailure[] = [];
    const failed = new Set<Segment['firstId']>();
    let isWaiting = false;
    try {
      let hole;
      // Read again after each hole: filling it joins segments, and the rank entries may have changed.
      while ((hole = this.findHole(startTs, failed))) {
        const progress = { hasSaved: false };
        try {
          // Ranks after a hole that is still to be filled would be wrong, and would make it permanent.
          // Series after a late one are ranked already, unless it was cut and still holds ranking.
          await this.#fill(hole, hole.left?.toTs ?? startTs, !isWaiting, progress);
        } catch (error) {
          this.#signal.throwIfAborted();
          failed.add(hole.right.firstId);
          isWaiting ||= isWaitedFor(hole);
          failures.push({
            hole,
            error,
            hasSaved: progress.hasSaved,
            isSaving: error instanceof SaveError,
          });
        }
      }
    } finally {
      this.#loadingTs = null;
    }
    return failures;
  }

  async #fill(
    { left, right, isShort }: FoundHole,
    fromTs: number,
    isRanking: boolean,
    progress: { hasSaved: boolean },
  ) {
    // A short hole is tried often and usually gives nothing: it shows as loading only when trades come.
    this.#loadingTs = isShort ? null : fromTs;
    const batches = this.#exchange.loadHole(this.#market, {
      after: left && { id: left.lastId, ts: left.toTs },
      fromTs,
      before: { id: right.firstId, ts: right.fromTs },
    });
    let writer: HoleWriter | undefined;
    try {
      for await (const trades of batches) {
        this.#signal.throwIfAborted();
        // Created only now: preparing it takes time, and a hole may give nothing at every attempt.
        const options = {
          storage: this.#storage,
          market: this.#market,
          hole: { left, right },
          fromTs,
          isRanking,
        };
        writer ??= saving(() => new HoleWriter(options));
        this.#loadingTs = saving(() => writer!.add(trades));
        this.#onSegments();
        await setImmediate(); // let live trades in
      }
      this.#signal.throwIfAborted();
      saving(() => {
        const segmentId = writer ? writer.finish() : left?.id;
        if (segmentId !== undefined) this.#storage.segments.join(segmentId, right.id);
        // The first trade may come long after the start: a quiet or a new ticker.
        if (!left) this.#storage.segments.startFrom(right.id, fromTs);
      });
    } catch (error) {
      // What was received is kept: the next attempt continues after it.
      if (writer && !(error instanceof SaveError) && !this.#signal.aborted)
        saving(() => writer!.keep());
      throw error;
    } finally {
      progress.hasSaved = writer?.hasSaved ?? false;
      // Joined, kept, or saved in part before a failure: the segments may have changed in any case.
      if (!this.#signal.aborted) this.#onSegments();
      if (writer && !this.#signal.aborted) this.#onWritten();
    }
  }
}
