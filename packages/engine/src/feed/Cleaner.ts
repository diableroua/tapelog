import { DAY, HOUR } from '@tapelog/core';
import { keepResults } from '../marks/index.ts';
import { cleanBefore, type Storage } from '../storage/index.ts';
import { nextTurn } from './nextTurn.ts';

/** What the interface can show, and an hour for the time between two cleanings. */
export const KEEP_MS = 7 * DAY + HOUR;
const EVERY_MS = HOUR;

interface Options {
  storage: Storage;
  /** Called when the segments of a market were cut to a later start. */
  onCut: (market: number) => void;
}

/**
 * Deletes what is older than KEEP_MS of every stored market, recorded or not, while live trades go on.
 * The results of marks are kept first, as they need the prices.
 */
export class Cleaner {
  #storage: Storage;

  #onCut: (market: number) => void;

  /** When the last cleaning began, by the clock. */
  #startedAt = -Infinity;

  #isCleaning = false;

  #isClosed = false;

  constructor({ storage, onCut }: Options) {
    this.#storage = storage;
    this.#onCut = onCut;
  }

  /** Starts a cleaning when one is due. Never rejects: a failure is logged, and the next cleaning tries again. */
  async run(): Promise<void> {
    const now = Date.now();
    // The absolute difference: a clock set back must not stop the cleaning until it has caught up.
    const isDue = Math.abs(now - this.#startedAt) >= EVERY_MS;
    if (this.#isClosed || this.#isCleaning || !isDue) return;
    this.#isCleaning = true;
    this.#startedAt = now;
    try {
      for (const market of this.#storage.markets.ids()) await this.#clean(market, now);
    } catch (error) {
      console.error('Cannot delete old data', error);
    } finally {
      this.#isCleaning = false;
    }
  }

  /** Nothing is read or deleted after this. */
  close() {
    this.#isClosed = true;
  }

  async #clean(market: number, now: number) {
    if (this.#isClosed) return;
    try {
      const deleteBefore = now - KEEP_MS;
      keepResults(this.#storage, market, { nowTs: now, deleteBefore });
      const cleaning = cleanBefore(this.#storage, market, deleteBefore, () => this.#onCut(market));
      while (!this.#isClosed && !cleaning.next().done) await nextTurn(); // let live trades in
    } catch (error) {
      console.error(this.#storage.markets.nameOf(market), 'Cannot delete old data', error);
    }
  }
}
