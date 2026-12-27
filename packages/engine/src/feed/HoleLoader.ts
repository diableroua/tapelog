import type { Market } from '@tapelog/contracts';
import { HistoryLimit, type Exchange } from '@tapelog/exchanges';
import type { Segment, Storage } from '../storage/index.ts';
import { findHoles, type FoundHole } from './findHole.ts';
import { HoleWriter } from './HoleWriter.ts';
import { nextTurn } from './nextTurn.ts';
import { SaveError } from './SaveError.ts';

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

function saving<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    throw new SaveError(error);
  }
}

/** Fills holes in stored data from the exchange, oldest first. */
export class HoleLoader {
  #storage: Storage;

  #market: Market;

  #exchange: Exchange;

  #signal: AbortSignal;

  #loadingTs: number | null = null;

  /** Holes that met a limit of the exchange, by the first trade after them: never tried again. */
  #permanent = new Set<Segment['firstId']>();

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

  /** Holes still to fill, oldest first, but those skipped. */
  holes(skipped = new Set<Segment['firstId']>()): FoundHole[] {
    const { id } = this.#market;
    return findHoles(this.#storage.segments.list(id), {
      nowTs: Date.now(),
      rankedTs: this.#storage.ranks.lastRankedTs(id),
      skipped: skipped.union(this.#permanent),
    });
  }

  /** The earliest hole still to fill, but those skipped. */
  findHole(skipped?: Set<Segment['firstId']>): FoundHole | undefined {
    return this.holes(skipped)[0];
  }

  /**
   * Tries every hole once. A hole that cannot be filled does not stop the others. Returns those that failed.
   * `isWaitedFor` tells the holes that series wait for: after one of them fails, later holes are stored unranked.
   * A hole that meets a limit of the exchange is permanent from then on: nothing waits for it.
   */
  async fillHoles(isWaitedFor: (hole: FoundHole) => boolean): Promise<HoleFailure[]> {
    const failures: HoleFailure[] = [];
    const failed = new Set<Segment['firstId']>();
    let isWaiting = false;
    try {
      // Read again after each hole: filling it joins segments, and the rank entries may have changed.
      for (let hole = this.findHole(failed); hole; hole = this.findHole(failed)) {
        const progress = { hasSaved: false };
        try {
          // Ranks after a hole that is still to be filled would be wrong, and would make it permanent.
          // Series after a late one are ranked already, unless it was cut and still holds ranking.
          await this.#fill(hole, !isWaiting, progress);
        } catch (error) {
          this.#signal.throwIfAborted();
          failed.add(hole.right.firstId);
          if (error instanceof HistoryLimit) this.#permanent.add(hole.right.firstId);
          else isWaiting ||= isWaitedFor(hole);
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

  /** A cleaning deletes the segment before a hole when it is older than 7 days: then there is no hole any more. */
  #isGone({ left }: FoundHole): boolean {
    return !this.#storage.segments.list(this.#market.id).some(({ id }) => id === left.id);
  }

  async #fill(hole: FoundHole, isRanking: boolean, progress: { hasSaved: boolean }) {
    const { left, right, isShort } = hole;
    // A short hole is tried often and usually gives nothing: it shows as loading only when trades come.
    this.#loadingTs = isShort ? null : left.toTs;
    const batches = this.#exchange.loadHole(this.#market, {
      after: { id: left.lastId, ts: left.toTs },
      fromTs: left.toTs,
      before: { id: right.firstId, ts: right.fromTs },
    });
    let writer: HoleWriter | undefined;
    try {
      for await (const trades of batches) {
        this.#signal.throwIfAborted();
        if (saving(() => this.#isGone(hole))) return;
        // Created only now: preparing it takes time, and a hole may give nothing at every attempt.
        const options = {
          storage: this.#storage,
          market: this.#market,
          hole,
          isRanking,
        };
        writer ??= saving(() => new HoleWriter(options));
        const opened = writer;
        this.#loadingTs = saving(() => opened.add(trades));
        this.#onSegments();
        await nextTurn(); // let live trades in
      }
      this.#signal.throwIfAborted();
      saving(() => {
        if (this.#isGone(hole)) return;
        writer?.finish();
        this.#storage.segments.join(left.id, right.id);
      });
    } catch (error) {
      if (error instanceof SaveError || this.#signal.aborted) throw error;
      if (saving(() => this.#isGone(hole))) return;
      // What was received is kept: the next attempt continues after it.
      if (writer) saving(() => writer!.keep());
      throw error;
    } finally {
      progress.hasSaved = writer?.hasSaved ?? false;
      // Joined, kept, or saved in part before a failure: the segments may have changed in any case.
      if (!this.#signal.aborted) this.#onSegments();
      if (writer && !this.#signal.aborted) this.#onWritten();
    }
  }
}
