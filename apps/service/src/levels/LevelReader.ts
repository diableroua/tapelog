import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import type { LevelColumn, LevelDetail, LevelsView, Market } from '@tapelog/contracts';
import { levelsView } from './levelsView.ts';
import type { Answer, Job, LevelQuery, Task } from './types.ts';

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void; worker: Worker };

/** The screen shows up to four exchanges, and a core is left for live trades. */
const WORKERS = Math.max(1, Math.min(4, availableParallelism() - 1));

/**
 * A market asked for within this time keeps its worker and its bars. Several open tabs poll different views
 * every few seconds: without this they would make the workers forget each other's markets at every poll.
 */
const RECENT_MS = 10_000;

/**
 * Runs level queries in workers: they read hundreds of thousands of bars and would hold up live trades.
 * Each market of a view is read by its home worker, which keeps its bars between queries; a new market gets
 * the worker with the fewest markets. Each worker runs its queries one after another.
 * A worker that stops fails its queries and is replaced at its next one.
 */
export class LevelReader {
	#dbPath: string;
	#workers: (Worker | undefined)[] = Array.from({ length: WORKERS }, () => undefined);
	/** The worker of each recently asked market. */
	#homes = new Map<number, number>();
	/** When each market was last asked for in a view. */
	#askedAt = new Map<number, number>();
	#nextId = 0;
	#pending = new Map<number, Pending>();

	constructor(dbPath: string) {
		this.#dbPath = dbPath;
	}

	/** The first market is the reference of the summary. */
	async view(markets: Market[], query: LevelQuery): Promise<LevelsView> {
		this.#remember(markets, Date.now());
		this.#sendKeepLists();
		const [reference] = markets;
		const columns = await Promise.all(
			markets.map((market, i) => {
				const task: Task = { kind: 'column', market, reference: i ? reference!.id : undefined, query };
				return this.#ask(this.#homes.get(market.id)!, task) as Promise<LevelColumn>;
			}),
		);
		return levelsView(columns, query.step);
	}

	/** A market without a home worker is read without keeping its bars, so no worker's cache grows. */
	detail(market: Market, query: LevelQuery, level: number) {
		const home = this.#homes.get(market.id);
		const task: Task = { kind: 'detail', market, query, level, isCached: home !== undefined };
		return this.#ask(home ?? this.#leastLoaded(), task) as Promise<LevelDetail>;
	}

	async close() {
		this.#failPending(() => true, new Error('Level reader closed'));
		await Promise.all(this.#workers.map((worker) => worker?.terminate()));
	}

	/** Forgets markets not asked for recently and gives the new ones a home. */
	#remember(markets: Market[], now: number) {
		for (const market of markets) this.#askedAt.set(market.id, now);
		for (const [market, askedAt] of this.#askedAt) {
			if (now - askedAt <= RECENT_MS) continue;
			this.#askedAt.delete(market);
			this.#homes.delete(market);
		}
		for (const market of markets) if (!this.#homes.has(market.id)) this.#homes.set(market.id, this.#leastLoaded());
	}

	/** Every started worker learns which markets to keep: one with none frees all its bars. */
	#sendKeepLists() {
		this.#workers.forEach((worker, slot) => {
			if (!worker) return;
			const kept = [...this.#homes].filter(([, home]) => home === slot).map(([market]) => market);
			this.#ask(slot, { kind: 'keep', kept }).catch(() => {}); // a failed worker forgets everything anyway
		});
	}

	#leastLoaded(): number {
		const loads = this.#workers.map(() => 0);
		for (const slot of this.#homes.values()) loads[slot]!++;
		return loads.indexOf(Math.min(...loads));
	}

	#ask(slot: number, task: Task): Promise<unknown> {
		const id = this.#nextId++;
		const worker = (this.#workers[slot] ??= this.#start(slot));
		worker.postMessage({ id, ...task } satisfies Job);
		return new Promise((resolve, reject) => this.#pending.set(id, { resolve, reject, worker }));
	}

	#start(slot: number): Worker {
		const worker = new Worker(new URL('./worker.ts', import.meta.url), { workerData: this.#dbPath });
		let failure: unknown;
		worker.on('message', (answer: Answer) => {
			const job = this.#pending.get(answer.id);
			this.#pending.delete(answer.id);
			if ('error' in answer) job?.reject(new Error(answer.error));
			else job?.resolve(answer.result);
		});
		worker.on('error', (error) => (failure = error));
		// 'exit' follows 'error' too, and also comes when a worker stops without one.
		worker.on('exit', () => {
			if (this.#workers[slot] === worker) this.#workers[slot] = undefined;
			this.#failPending((job) => job.worker === worker, new Error('Level worker stopped', { cause: failure }));
		});
		return worker;
	}

	#failPending(isFailed: (job: Pending) => boolean, error: Error) {
		for (const [id, job] of this.#pending) {
			if (!isFailed(job)) continue;
			job.reject(error);
			this.#pending.delete(id);
		}
	}
}
