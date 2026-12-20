// Level queries read hundreds of thousands of bars, so they run away from the thread that takes live trades.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import type { Market } from './api.ts';
import { levelDetail, levelRows, type LevelQuery } from './queries.ts';
import { Storage } from './storage.ts';

type Job = { id: number; market: Market; query: LevelQuery; level?: number };
type Answer = { id: number; result?: unknown; error?: string };

/** Runs level queries one after another in a worker thread. */
export class LevelReader {
	#worker: Worker;
	#nextId = 0;
	#pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();

	constructor(dbPath: string) {
		this.#worker = new Worker(new URL(import.meta.url), { workerData: dbPath });
		this.#worker.on('message', ({ id, result, error }: Answer) => {
			const job = this.#pending.get(id)!;
			this.#pending.delete(id);
			if (error === undefined) job.resolve(result);
			else job.reject(new Error(error));
		});
		this.#worker.on('error', (error) => {
			throw error;
		});
	}

	/** All levels, or the details of one when `level` is given. */
	read(market: Market, query: LevelQuery, level?: number): Promise<unknown> {
		const id = this.#nextId++;
		return new Promise((resolve, reject) => {
			this.#pending.set(id, { resolve, reject });
			this.#worker.postMessage({ id, market, query, level } satisfies Job);
		});
	}

	close() {
		return this.#worker.terminate();
	}
}

if (!isMainThread && parentPort) {
	const port = parentPort;
	const storage = new Storage(workerData as string);
	port.on('message', ({ id, market, query, level }: Job) => {
		let answer: Answer;
		try {
			answer = {
				id,
				result:
					level === undefined
						? levelRows(storage, market, query)
						: levelDetail(storage, market, level, query),
			};
		} catch (error) {
			answer = { id, error: String(error) };
		}
		port.postMessage(answer);
	});
}
