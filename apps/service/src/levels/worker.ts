import { parentPort, workerData } from 'node:worker_threads';
import { openDatabase } from '../storage/index.ts';
import { BarCache } from './BarCache.ts';
import { levelDetail } from './levelDetail.ts';
import { levelColumn } from './levelsView.ts';
import type { Answer, Job } from './jobs.ts';

const storage = openDatabase(workerData as string, { isReadOnly: true });
const cache = new BarCache(storage);

function run(job: Job) {
  switch (job.kind) {
    case 'keep':
      return cache.keepOnly(job.kept);
    case 'detail':
      return levelDetail(
        storage,
        job.isCached ? cache : new BarCache(storage),
        job.market,
        job.level,
        job.query,
      );
    case 'column':
      return levelColumn(
        storage,
        cache,
        job.market,
        job.reference,
        job.query,
        job.offline,
        job.nowTs,
      );
    default:
      return job satisfies never;
  }
}

function answer(job: Job): Answer {
  try {
    return { id: job.id, result: run(job) };
  } catch (error) {
    return { id: job.id, error: String(error) };
  }
}

parentPort!.on('message', (job: Job) => parentPort!.postMessage(answer(job)));
