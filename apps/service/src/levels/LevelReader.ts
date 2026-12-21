import { Worker } from 'node:worker_threads';
import type { LevelDetail, LevelsView, Market } from '@tapelog/contracts';
import type { Answer, Job, LevelQuery, Task } from './types.ts';

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };

/**
 * Runs level queries one after another in a worker: they read hundreds of thousands of bars
 * and would hold up live trades. A failed worker is replaced at the next query.
 */
export class LevelReader {
	#dbPath: string;
	#worker: Worker | undefined;
	#nextId = 0;
	#pending = new Map<number, Pending>();

	constructor(dbPath: string) {
		this.#dbPath = dbPath;
	}

	/** The first market is the reference of the summary. */
	view(markets: Market[], query: LevelQuery) {
		return this.#ask({ kind: 'view', markets, query }) as Promise<LevelsView>;
	}

	detail(market: Market, query: LevelQuery, level: number) {
		return this.#ask({ kind: 'detail', market, query, level }) as Promise<LevelDetail>;
	}

	async close() {
		await this.#worker?.terminate();
	}

	#ask(task: Task): Promise<unknown> {
		const id = this.#nextId++;
		this.#worker ??= this.#start();
		this.#worker.postMessage({ id, ...task } satisfies Job);
		return new Promise((resolve, reject) => this.#pending.set(id, { resolve, reject }));
	}

	#start(): Worker {
		const worker = new Worker(new URL('./worker.ts', import.meta.url), { workerData: this.#dbPath });
		worker.on('message', (answer: Answer) => {
			const job = this.#pending.get(answer.id);
			this.#pending.delete(answer.id);
			if ('error' in answer) job?.reject(new Error(answer.error));
			else job?.resolve(answer.result);
		});
		worker.on('error', (error) => {
			this.#worker = undefined;
			for (const job of this.#pending.values()) job.reject(new Error('Level worker failed', { cause: error }));
			this.#pending.clear();
		});
		return worker;
	}
}
