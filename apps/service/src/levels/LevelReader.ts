import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import type { LevelColumn, LevelDetail, LevelsView, Market } from '@tapelog/contracts';
import { levelsView } from './levelsView.ts';
import type { Answer, Job, LevelQuery, Task } from './types.ts';

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };

/** The screen shows up to four exchanges, and a core is left for live trades. */
const WORKERS = Math.max(1, Math.min(4, availableParallelism() - 1));

/**
 * Runs level queries in workers: they read hundreds of thousands of bars and would hold up live trades.
 * The markets of a view are read in parallel, each by the worker that keeps its bars. Each worker runs
 * its queries one after another. A failed worker is replaced at its next query.
 */
export class LevelReader {
	#dbPath: string;
	#workers: (Worker | undefined)[] = Array.from({ length: WORKERS }, () => undefined);
	/** The worker that read a market last, and so keeps its bars. */
	#homes = new Map<number, number>();
	#nextId = 0;
	#pending = new Map<number, Pending & { slot: number }>();

	constructor(dbPath: string) {
		this.#dbPath = dbPath;
	}

	/** The first market is the reference of the summary. */
	async view(markets: Market[], query: LevelQuery): Promise<LevelsView> {
		const [reference] = markets;
		const slotOf = (i: number) => i % WORKERS;
		const columns = await Promise.all(
			markets.map((market, i) => {
				this.#homes.set(market.id, slotOf(i));
				// The worker forgets the markets the screen no longer shows.
				const kept = markets.filter((_, j) => slotOf(j) === slotOf(i)).map((item) => item.id);
				const task: Task = { kind: 'column', market, reference: i ? reference!.id : undefined, kept, query };
				return this.#ask(slotOf(i), task) as Promise<LevelColumn>;
			}),
		);
		return levelsView(columns, query.step);
	}

	detail(market: Market, query: LevelQuery, level: number) {
		const task: Task = { kind: 'detail', market, query, level };
		return this.#ask(this.#homes.get(market.id) ?? 0, task) as Promise<LevelDetail>;
	}

	async close() {
		await Promise.all(this.#workers.map((worker) => worker?.terminate()));
	}

	#ask(slot: number, task: Task): Promise<unknown> {
		const id = this.#nextId++;
		const worker = (this.#workers[slot] ??= this.#start(slot));
		worker.postMessage({ id, ...task } satisfies Job);
		return new Promise((resolve, reject) => this.#pending.set(id, { resolve, reject, slot }));
	}

	#start(slot: number): Worker {
		const worker = new Worker(new URL('./worker.ts', import.meta.url), { workerData: this.#dbPath });
		worker.on('message', (answer: Answer) => {
			const job = this.#pending.get(answer.id);
			this.#pending.delete(answer.id);
			if ('error' in answer) job?.reject(new Error(answer.error));
			else job?.resolve(answer.result);
		});
		worker.on('error', (error) => {
			this.#workers[slot] = undefined;
			for (const [id, job] of this.#pending) {
				if (job.slot !== slot) continue;
				job.reject(new Error('Level worker failed', { cause: error }));
				this.#pending.delete(id);
			}
		});
		return worker;
	}
}
