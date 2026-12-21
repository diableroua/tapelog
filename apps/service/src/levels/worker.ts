import { parentPort, workerData } from 'node:worker_threads';
import { openStorage } from '../storage/index.ts';
import { levelDetail } from './levelDetail.ts';
import { levelsView } from './levelsView.ts';
import type { Answer, Job } from './types.ts';

const storage = openStorage(workerData as string);

function answer(job: Job): Answer {
	try {
		const result =
			job.kind === 'view'
				? levelsView(storage, job.markets, job.query)
				: levelDetail(storage, job.market, job.level, job.query);
		return { id: job.id, result };
	} catch (error) {
		return { id: job.id, error: String(error) };
	}
}

parentPort!.on('message', (job: Job) => parentPort!.postMessage(answer(job)));
