import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import type { Interval, LevelColumn, LevelDetail, LevelsView, Market } from '@tapelog/contracts';
import { levelsView } from './levelsView.ts';
import { RECENT_MS, type Answer, type Job, type LevelQuery, type Task } from './types.ts';

interface Queued {
  job: Job;
  signal: AbortSignal | undefined;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}
/** A worker, started at its first job, the job it runs and those waiting for it. */
interface Slot {
  worker: Worker | undefined;
  running: Queued | undefined;
  queue: Queued[];
}

/**
 * `offline`: spans without a connection since each market's last stored trade, see gapsOf; a market not in it had
 * none. `signal`: the query is no longer wanted.
 */
export interface ViewOptions {
  offline?: ReadonlyMap<number, Interval[]>;
  signal?: AbortSignal | undefined;
}

/** The screen shows up to four exchanges, and a core is left for live trades. */
const WORKERS = Math.max(1, Math.min(4, availableParallelism() - 1));

/**
 * Runs level queries in workers: they read hundreds of thousands of bars and would hold up live trades.
 * Each market of a view is read by its home worker, which keeps its bars between queries; a new market gets
 * the worker with the fewest markets. A market asked for within RECENT_MS keeps its worker: several open tabs
 * poll different views, and they must not make the workers forget each other's markets at every poll.
 * Each worker gets one job at a time; a job whose query was abandoned while it waited is skipped.
 * A worker that stops fails its jobs and is replaced at its next one.
 */
export class LevelReader {
  #dbPath: string;

  #slots: Slot[] = Array.from({ length: WORKERS }, () => ({
    worker: undefined,
    running: undefined,
    queue: [],
  }));

  /** The worker of each recently asked market. */
  #homes = new Map<number, number>();

  /** When each market was last asked for in a view. */
  #askedAt = new Map<number, number>();

  #nextId = 0;

  constructor(dbPath: string) {
    this.#dbPath = dbPath;
  }

  /** The first market is the reference of the summary. */
  async view(
    markets: Market[],
    query: LevelQuery,
    { offline, signal }: ViewOptions = {},
  ): Promise<LevelsView> {
    const nowTs = Date.now();
    this.#remember(markets, nowTs);
    this.#sendKeepLists();
    const [reference] = markets;
    const columns = await Promise.all(
      markets.map((market, i) => {
        const task: Task = {
          kind: 'column',
          market,
          reference: i ? reference!.id : undefined,
          query,
          offline: offline?.get(market.id) ?? [],
          nowTs,
        };
        return this.#ask(this.#homes.get(market.id)!, task, signal) as Promise<LevelColumn>;
      }),
    );
    return levelsView(columns, query.step);
  }

  /** A market without a home worker is read without keeping its bars, so no worker's cache grows. */
  detail(market: Market, query: LevelQuery, level: number, signal?: AbortSignal) {
    const home = this.#homes.get(market.id);
    const task: Task = { kind: 'detail', market, query, level, isCached: home !== undefined };
    return this.#ask(home ?? this.#leastLoaded(), task, signal) as Promise<LevelDetail>;
  }

  async close() {
    const error = new Error('Level reader closed');
    const workers = this.#slots.map((slot) => slot.worker);
    for (const slot of this.#slots) this.#fail(slot, error);
    await Promise.all(workers.map((worker) => worker?.terminate()));
  }

  /** Forgets markets not asked for recently and gives the new ones a home. */
  #remember(markets: Market[], now: number) {
    for (const market of markets) this.#askedAt.set(market.id, now);
    for (const [market, askedAt] of this.#askedAt) {
      if (now - askedAt <= RECENT_MS) continue;
      this.#askedAt.delete(market);
      this.#homes.delete(market);
    }
    for (const market of markets)
      if (!this.#homes.has(market.id)) this.#homes.set(market.id, this.#leastLoaded());
  }

  /** Every started worker learns which markets to keep: one with none frees all its bars. */
  #sendKeepLists() {
    this.#slots.forEach(({ worker }, slot) => {
      if (!worker) return;
      const kept = [...this.#homes].filter(([, home]) => home === slot).map(([market]) => market);
      this.#ask(slot, { kind: 'keep', kept }).catch(() => {}); // a failed worker forgets everything anyway
    });
  }

  #leastLoaded(): number {
    const loads = this.#slots.map(() => 0);
    for (const slot of this.#homes.values()) loads[slot]!++;
    return loads.indexOf(Math.min(...loads));
  }

  #ask(slot: number, task: Task, signal?: AbortSignal): Promise<unknown> {
    return new Promise((resolve, reject) => {
      this.#slots[slot]!.queue.push({
        job: { id: this.#nextId++, ...task },
        signal,
        resolve,
        reject,
      });
      this.#sendNext(slot);
    });
  }

  /** Sends the next wanted job when the worker is free. */
  #sendNext(index: number) {
    const slot = this.#slots[index]!;
    while (!slot.running && slot.queue.length) {
      const queued = slot.queue.shift()!;
      if (queued.signal?.aborted) {
        queued.reject(queued.signal.reason);
        continue;
      }
      slot.running = queued;
      try {
        (slot.worker ??= this.#start(index)).postMessage(queued.job);
      } catch (error) {
        this.#fail(slot, error instanceof Error ? error : new Error(String(error))); // tried again at the next job
      }
    }
  }

  #start(index: number): Worker {
    const slot = this.#slots[index]!;
    const worker = new Worker(new URL('./worker.ts', import.meta.url), {
      workerData: this.#dbPath,
    });
    let failure: unknown;
    worker.on('message', (answer: Answer) => {
      const running = slot.running;
      if (slot.worker !== worker || running?.job.id !== answer.id) return;
      slot.running = undefined;
      if ('error' in answer) running.reject(new Error(answer.error));
      else running.resolve(answer.result);
      this.#sendNext(index);
    });
    worker.on('error', (error) => {
      failure = error;
    });
    // 'exit' follows 'error' too, and also comes when a worker stops without one.
    worker.on('exit', () => {
      if (slot.worker !== worker) return;
      this.#fail(slot, new Error('Level worker stopped', { cause: failure }));
    });
    return worker;
  }

  /** Fails the running and waiting jobs of a worker and stops it: it is replaced at its next job. */
  #fail(slot: Slot, error: Error) {
    const jobs = [slot.running, ...slot.queue];
    void slot.worker?.terminate(); // when it is still running, as after a message it could not take
    Object.assign(slot, { worker: undefined, running: undefined, queue: [] });
    for (const queued of jobs) queued?.reject(error);
  }
}
