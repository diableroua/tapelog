import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Market } from '@tapelog/contracts';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { Ingest } from '../feed/Ingest.ts';
import { openDatabase } from '../storage/index.ts';
import { market } from '../testing/market.ts';
import { makeTrades } from '../testing/trades.ts';
import { BarCache } from './BarCache.ts';
import { LevelReader } from './LevelReader.ts';
import { levelDetail } from './levelDetail.ts';
import { levelColumn } from './levelsView.ts';
import type { Job } from './jobs.ts';
import { RECENT_MS } from './types.ts';

/** Every worker the reader starts, with the jobs sent to it. */
interface Recorded {
  jobs: Job[];
  /** The most jobs sent and not answered yet at any time. */
  maxWaiting: number;
  emit: (event: string, value: unknown) => void;
  terminate: () => Promise<number>;
}
/** `starts`: how many of the next workers fail to start. */
const { started, failing } = vi.hoisted(() => ({
  started: [] as Recorded[],
  failing: { starts: 0 },
}));

vi.mock('node:worker_threads', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:worker_threads')>();
  class RecordedWorker extends original.Worker {
    jobs: Job[] = [];

    maxWaiting = 0;

    #waiting = 0;

    constructor(...args: ConstructorParameters<typeof original.Worker>) {
      if (failing.starts > 0 && failing.starts--) throw new Error('Cannot start a worker');
      super(...args);
      started.push(this);
      this.on('message', () => this.#waiting--);
    }

    override postMessage(...args: Parameters<InstanceType<typeof original.Worker>['postMessage']>) {
      this.jobs.push(args[0] as Job);
      this.maxWaiting = Math.max(this.maxWaiting, ++this.#waiting);
      super.postMessage(...args);
    }
  }
  return { ...original, Worker: RecordedWorker };
});

// Two workers on every machine.
vi.mock('node:os', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:os')>()),
  availableParallelism: () => 3,
}));

const dir = mkdtempSync(join(tmpdir(), 'tapelog-'));
afterAll(() => rmSync(dir, { recursive: true }));
afterEach(() => {
  started.length = 0;
  vi.useRealTimers();
});

const marketWithId = (id: number): Market => ({ ...market, id, symbol: `M${id}` });
const [a, b, c] = [0, 1, 2].map(marketWithId) as [Market, Market, Market];
const query = { fromTs: 0, toTs: 60_000, step: 10, xBps: 20, horizonMs: 60_000 };

/** A database of markets a, b and c with a few trades each. */
function smallDatabase(name: string) {
  const path = join(dir, name);
  const storage = openDatabase(path);
  for (const stored of [a, b, c]) {
    const ingest = new Ingest({ storage, market: stored });
    [50_005, 50_015, 50_025].forEach((price, i) =>
      ingest.push({ id: i, ts: i * 1000, price, qty: 1, side: 1 }),
    );
    ingest.commit(true);
  }
  storage.close();
  return path;
}

/** The worker that got each market's last column job, and the keep lists of the last view by worker. */
function sentJobs() {
  const homes = new Map<number, number>();
  const kept = started.map((worker) => worker.jobs.findLast((job) => job.kind === 'keep')?.kept);
  started.forEach((worker, slot) => {
    for (const job of worker.jobs) if (job.kind === 'column') homes.set(job.market.id, slot);
  });
  return { homes, kept };
}

it('reads the markets of a view in workers as one process would, also when polled', async () => {
  const path = join(dir, 'levels.db');
  const storage = openDatabase(path);
  const other: Market = { ...market, id: 1, symbol: 'OTHER' };
  const trades = makeTrades(1);
  for (const [stored, shift] of [[market, 0] as const, [other, 7.3] as const]) {
    const ingest = new Ingest({ storage, market: stored });
    for (const trade of trades) ingest.push({ ...trade, price: trade.price + shift });
    ingest.commit(true);
  }
  const week = { fromTs: 0, toTs: trades.at(-1)!.ts, step: 50, xBps: 20, horizonMs: 3600_000 };
  const cache = new BarCache(storage);
  const columnsFrom = (fromTs: number) =>
    [market, other].map((m, i) =>
      levelColumn(
        storage,
        cache,
        m,
        i ? market.id : undefined,
        { ...week, fromTs },
        [],
        Date.now(),
      ),
    );
  const { level } = columnsFrom(0)[0]!.rows.find((row) => row.visits > 1)!;

  const reader = new LevelReader(path);
  try {
    // The second query is answered from the bars the workers keep, the third drops the first second.
    for (const fromTs of [0, 0, 1000]) {
      expect((await reader.view([market, other], { ...week, fromTs })).columns).toEqual(
        columnsFrom(fromTs),
      );
    }
    expect(await reader.detail(market, week, level)).toEqual(
      levelDetail(storage, cache, market, level, week),
    );
  } finally {
    await reader.close();
    storage.close();
  }
}, 20_000); // starting the workers takes seconds when all tests run

it('keeps each market in its worker while any view asked for it recently, then frees it', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const reader = new LevelReader(smallDatabase('homes.db'));
  try {
    await reader.view([a, b], query);
    expect(sentJobs().homes).toEqual(
      new Map([
        [0, 0],
        [1, 1],
      ]),
    );

    // Another tab: b stays where its bars are, the new market goes to the worker with fewer markets.
    await reader.view([b, c], query);
    expect(sentJobs()).toEqual({
      homes: new Map([
        [0, 0],
        [1, 1],
        [2, 0],
      ]),
      kept: [[0, 2], [1]],
    });

    // Polled every 20 s, a market stays where its bars are.
    vi.setSystemTime(Date.now() + 20_000);
    await reader.view([a, b], query);
    vi.setSystemTime(Date.now() + 20_000);
    await reader.view([b, c], query);
    expect(sentJobs().kept).toEqual([[0, 2], [1]]);

    // Nothing asked for a and b for over a minute: their bars are freed, and a is read without keeping them.
    vi.setSystemTime(Date.now() + RECENT_MS + 1);
    await reader.view([c], query);
    expect(sentJobs().kept).toEqual([[2], []]);
    await reader.detail(a, query, 5000);
    expect(started.flatMap((worker) => worker.jobs).at(-1)).toMatchObject({
      kind: 'detail',
      isCached: false,
    });
  } finally {
    await reader.close();
  }
}, 20_000);

it('fails the queries of a stopped worker and replaces it', async () => {
  const reader = new LevelReader(smallDatabase('failure.db'));
  try {
    const expected = (await reader.view([a, b], query)).columns;
    const asked = reader.view([a, b], query);
    const failed = new Error('out of memory');
    started[1]!.emit('error', failed);
    started[1]!.emit('exit', 1);
    await expect(asked).rejects.toMatchObject({ message: 'Level worker stopped', cause: failed });
    await started[1]!.terminate(); // only its events were faked

    expect((await reader.view([a, b], query)).columns).toEqual(expected);
    expect(started).toHaveLength(3);
    expect(started[2]!.jobs.map((job) => job.kind)).toEqual(['column']);
  } finally {
    await reader.close();
  }
}, 20_000);

it('fails the queries still running when it closes', async () => {
  const reader = new LevelReader(smallDatabase('closing.db'));
  const asked = expect(reader.view([a, b], query)).rejects.toThrow('Level reader closed');
  await reader.close();
  await asked;
}, 20_000);

it('sends a worker one job at a time and skips the queries abandoned while they waited', async () => {
  const reader = new LevelReader(smallDatabase('abandoned.db'));
  try {
    await reader.view([a, b], query);
    const abandoned = new AbortController();
    const kept = reader.view([a], query);
    const dropped = reader.view([a], { ...query, toTs: 30_000 }, { signal: abandoned.signal });
    const detail = reader.detail(a, query, 5000, abandoned.signal);
    abandoned.abort();
    await expect(dropped).rejects.toMatchObject({ name: 'AbortError' });
    await expect(detail).rejects.toMatchObject({ name: 'AbortError' });
    expect((await kept).columns[0]!.market).toBe(0);
    // The abandoned jobs never reached the worker, and nothing was sent before the job ahead was answered.
    expect(started[0]!.jobs.map((job) => job.kind)).toEqual(['column', 'keep', 'column', 'keep']);
    expect(started[0]!.maxWaiting).toBe(1);
  } finally {
    await reader.close();
  }
}, 20_000);

it('tells a worker when each market was not connected', async () => {
  const reader = new LevelReader(smallDatabase('live.db'));
  try {
    const offline = new Map([[1, [{ fromTs: 0, toTs: 400_000 }]]]);
    const view = await reader.view([a, b], { ...query, toTs: 400_000 }, { offline });
    expect(view.columns.map((column) => [column.gaps, column.isIncomplete])).toEqual([
      [[], false],
      [[{ fromTs: 2000, toTs: 400_000 }], true],
    ]);
  } finally {
    await reader.close();
  }
}, 20_000);

it('fails the jobs of a worker that cannot start, and starts one at its next job', async () => {
  const reader = new LevelReader(smallDatabase('start.db'));
  try {
    failing.starts = 1;
    await expect(reader.view([a], query)).rejects.toThrow('Cannot start a worker');
    expect((await reader.view([a], query)).columns.map((column) => column.market)).toEqual([0]);
  } finally {
    await reader.close();
  }
}, 20_000);
