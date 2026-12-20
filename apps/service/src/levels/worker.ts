import { parentPort, workerData } from 'node:worker_threads';
import { openStorage } from '../storage/index.ts';
import { levelDetail } from './levelDetail.ts';
import { levelRows } from './levelRows.ts';
import type { Answer, Job } from './types.ts';

const storage = openStorage(workerData as string);

function answer({ id, market, query, level }: Job): Answer {
	try {
		const result =
			level === undefined ? levelRows(storage, market, query) : levelDetail(storage, market, level, query);
		return { id, result };
	} catch (error) {
		return { id, error: String(error) };
	}
}

parentPort!.on('message', (job: Job) => parentPort!.postMessage(answer(job)));
