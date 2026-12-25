import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { constants, DatabaseSync } from 'node:sqlite';
import { expect, it, onTestFinished, vi } from 'vitest';
import { lockDatabase } from './lockDatabase.ts';
import { MIGRATIONS } from './migrations.ts';
import { openStorage } from './Storage.ts';

/**
 * A database path in a new temp folder. Handles passed to `keep` are closed before the folder is removed, even
 * when the test fails: an open database cannot be deleted on Windows, and that error would hide the failure.
 */
function tempDatabase() {
  const dir = mkdtempSync(join(tmpdir(), 'tapelog-'));
  const closers: (() => unknown)[] = [];
  onTestFinished(async () => {
    for (const close of closers.reverse()) {
      try {
        await close();
      } catch {
        // closed by the test already
      }
    }
    rmSync(dir, { recursive: true, force: true });
  });
  const keep = <T extends { close: () => unknown }>(handle: T) => {
    closers.push(() => handle.close());
    return handle;
  };
  return { path: join(dir, 'test.db'), keep };
}

it('upgrades a database made before versions were counted', () => {
  const { path, keep } = tempDatabase();
  const old = keep(new DatabaseSync(path));
  old.exec(`CREATE TABLE segments (
      market INTEGER, fromId INTEGER, toId INTEGER, fromTs INTEGER, toTs INTEGER, PRIMARY KEY (market, fromId)
    ) WITHOUT ROWID; INSERT INTO segments VALUES (0, 10, 20, 100, 200), (0, 30, 40, 300, 400)`);
  old.close();
  for (let i = 0; i < 2; i++) {
    const storage = keep(openStorage(path));
    expect(storage.segments.list(0)).toEqual([
      { id: 1, firstId: 10, lastId: 20, fromTs: 100, toTs: 200 },
      { id: 2, firstId: 30, lastId: 40, fromTs: 300, toTs: 400 },
    ]);
    storage.close();
  }
});

/** A database left by the version that recorded only Binance, holding the given extra tickers. */
function makeVersion3(path: string, values: string) {
  const old = new DatabaseSync(path);
  try {
    for (const migration of MIGRATIONS.slice(0, 3)) old.exec(migration);
    old.exec(`INSERT INTO markets (id, exchange, type, symbol, contractUsd, tickSize, baseStep) VALUES ${values};
    PRAGMA user_version = 3`);
  } finally {
    old.close();
  }
}

const userVersion = (db: DatabaseSync) =>
  (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;

it('opens a database read-only without changing its schema', () => {
  const { path, keep } = tempDatabase();
  makeVersion3(path, `(2, 'Binance', 'coinm', 'BTCUSD_PERP', 100, 0.1, 10)`);
  const reader = keep(openStorage(path, { isReadOnly: true }));
  expect(reader.segments.list(0)).toEqual([]);
  expect(() => reader.segments.add(0, { firstId: 1, lastId: 1, fromTs: 0, toTs: 0 })).toThrow(
    /readonly/,
  );
  reader.close();
  expect(userVersion(keep(new DatabaseSync(path)))).toBe(3);
});

it('leaves a database at its old version when a step of an upgrade fails', () => {
  const { path, keep } = tempDatabase();
  makeVersion3(path, `(2, 'Binance', 'coinm', 'BTCUSD_PERP', 100, 0.1, 10)`);
  const db = keep(new DatabaseSync(path));
  // Step 4 renames contractUsd, then fails to add a column that is already there.
  db.exec('ALTER TABLE markets ADD COLUMN base TEXT');
  expect(() => keep(openStorage(path))).toThrow(/duplicate column name: base/);
  expect(userVersion(db)).toBe(3);
  const columns = (db.prepare('PRAGMA table_info(markets)').all() as { name: string }[]).map(
    ({ name }) => name,
  );
  expect(columns).toContain('contractUsd');
  expect(columns).not.toContain('contractSize');
});

it('gives the tickers of a version 3 database their coin and keeps contract sizes', () => {
  const { path, keep } = tempDatabase();
  makeVersion3(path, `(2, 'Binance', 'coinm', 'BTCUSD_PERP', 100, 0.1, 10)`);
  const storage = keep(openStorage(path));
  const fields = [
    'id',
    'exchange',
    'type',
    'symbol',
    'base',
    'contractSize',
    'tickSize',
    'baseStep',
  ] as const;
  expect(storage.markets.list().map((market) => fields.map((field) => market[field]))).toEqual([
    [0, 'Binance', 'usdm', 'BTCUSDT', 'BTC', null, 0.1, 10],
    [1, 'Binance', 'usdm', 'ETHUSDT', 'ETH', null, 0.01, 0.5],
    [2, 'Binance', 'coinm', 'BTCUSD_PERP', 'BTC', 100, 0.1, 10],
  ]);
});

it('finds the coin behind every dollar quote of a version 3 database', () => {
  const { path, keep } = tempDatabase();
  const symbols = ['BTCFDUSD', 'ETHUSDC', 'SOLUSD1', 'ETHUSD_270326', '1000PEPEUSDT', 'USDCUSDT'];
  makeVersion3(
    path,
    symbols.map((symbol, i) => `(${i + 2}, 'Binance', 'spot', '${symbol}', null, 1, 1)`).join(),
  );
  const storage = keep(openStorage(path));
  const bases = storage.markets.list().map((market) => market.base);
  expect(bases).toEqual(['BTC', 'ETH', 'BTC', 'ETH', 'SOL', 'ETH', '1000PEPE', 'USDC']);
});

it('updates the coin of a ticker added again', () => {
  const { markets, close } = openStorage(':memory:');
  const ticker = {
    exchange: 'Binance',
    type: 'usdm' as const,
    symbol: 'BTCUSDT',
    contractSize: null,
  };
  const id = markets.add({ ...ticker, base: 'XBT', tickSize: 0.5, baseStep: 50 });
  expect(id).toBe(0);
  expect(markets.list()[0]).toMatchObject({ base: 'XBT', tickSize: 0.5, baseStep: 10 });
  close();
});

it('refuses a database of a newer version', () => {
  const { path, keep } = tempDatabase();
  const newer = keep(new DatabaseSync(path));
  newer.exec('PRAGMA user_version = 999');
  newer.close();
  expect(() => keep(openStorage(path))).toThrow('newer version');
});

it('extends and joins segments with text ids', () => {
  const { segments, close } = openStorage(':memory:');
  const left = segments.add(0, { firstId: 'a', lastId: 'b', fromTs: 1, toTs: 2 });
  const right = segments.add(0, { firstId: 'x', lastId: 'y', fromTs: 5, toTs: 6 });
  segments.extend(left, 'w', 4);
  segments.join(left, right);
  expect(segments.list(0)).toEqual([{ id: right, firstId: 'a', lastId: 'y', fromTs: 1, toTs: 6 }]);
  close();
});

it('splits a segment between two of its trades, the earlier part keeping the id', () => {
  const { segments, close } = openStorage(':memory:');
  const id = segments.add(0, { firstId: 'a', lastId: 'z', fromTs: 1, toTs: 9 });
  // Both ends of the hole in one millisecond: the earlier part still comes first.
  const laterId = segments.split(0, segments.list(0)[0]!, { id: 'b', ts: 4 }, { id: 'd', ts: 4 });
  expect(segments.list(0)).toEqual([
    { id, firstId: 'a', lastId: 'b', fromTs: 1, toTs: 4 },
    { id: laterId, firstId: 'd', lastId: 'z', fromTs: 4, toTs: 9 },
  ]);
  close();
});

it('extends the segment it is given with a saved batch, and starts one when given none', () => {
  const storage = openStorage(':memory:');
  const empty = { bars: [], cells: [], series: [], ranks: [] };
  const id = storage.save(
    0,
    { ...empty, trades: { firstId: 1, lastId: 5, fromTs: 100, toTs: 150 } },
    undefined,
  );
  expect(
    storage.save(0, { ...empty, trades: { firstId: 6, lastId: 9, fromTs: 160, toTs: 200 } }, id),
  ).toBe(id);
  // Only series of saved trades closed: the segment stays as it is.
  expect(storage.save(0, { ...empty, trades: undefined }, id)).toBe(id);
  expect(storage.segments.list(0)).toEqual([
    { id: 1, firstId: 1, lastId: 9, fromTs: 100, toTs: 200 },
  ]);
  storage.close();
});

it('saves a batch completely or not at all', () => {
  const storage = openStorage(':memory:');
  const bar = { ts: 0, open: 1, high: 1, low: 1, close: 1 };
  const trades = { firstId: 1, lastId: 2, fromTs: 0, toTs: 5 };
  const broken = { knownTs: 1, side: 1 as const, size: {} as number, effect: 1, sizeClass: null };
  expect(() =>
    storage.save(0, { trades, bars: [bar], cells: [], series: [], ranks: [broken] }, undefined),
  ).toThrow();
  expect(storage.bars.range(0, 0, 10)).toEqual([]);
  expect(storage.segments.list(0)).toEqual([]);
  storage.close();
});

it('lets only one process use a database', () => {
  const { path, keep } = tempDatabase();
  const first = keep({ close: lockDatabase(path) });
  expect(() => keep({ close: lockDatabase(path) })).toThrow('already using');
  first.close();
  keep({ close: lockDatabase(path) });
});

it('frees a database when the process that locked it is killed', async () => {
  const { path, keep } = tempDatabase();
  const module = pathToFileURL(join(import.meta.dirname, 'lockDatabase.ts')).href;
  const code = `const { lockDatabase } = await import(${JSON.stringify(module)});
lockDatabase(process.argv[1]);
process.stdout.write('locked');
setInterval(() => {}, 1 << 30);`;
  const writer = spawn(process.execPath, ['--input-type=module', '-e', code, path], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exited = once(writer, 'exit');
  keep({
    close: () => {
      writer.kill();
      return exited;
    },
  });
  const [said] = (await once(writer.stdout, 'data')) as [Buffer];
  expect(said.toString()).toBe('locked');
  expect(() => keep({ close: lockDatabase(path) })).toThrow('already using');
  writer.kill(); // no chance to unlock: the system drops the lock
  await exited;
  keep({ close: lockDatabase(path) });
});

it('finds series exactly on the edge of a level', () => {
  const storage = openStorage(':memory:');
  const base = {
    market: 0,
    side: 1 as const,
    startTs: 0,
    priceBefore: 1,
    usd: 5,
    trades: 1,
    effectBps: 0,
  };
  const unknown = {
    sizeRank: null,
    efficiency: null,
    label: null,
    ret10: null,
    ret60: null,
    ret300: null,
    revertedTs: null,
  };
  const prices = [1.14, 1.15, 1.16]; // 115 * 0.01 is a little more than 1.15
  storage.series.add(
    prices.map((lastPrice, i) => ({ ...base, ...unknown, knownTs: i, lastPrice })),
  );
  for (const { level } of storage.series.largestByLevel(0, 0, 10, 0.01)) {
    expect(storage.series.largestAt(0, 0, 10, 0.01, level).map((row) => row.lastPrice)).toEqual([
      level / 100,
    ]);
  }
  storage.close();
});

it('reads series known at the same moment in the order in which they are ranked live', () => {
  const { ranks } = openStorage(':memory:');
  const entry = { knownTs: 1, size: 1, effect: 1, sizeClass: null };
  ranks.add(0, [
    { ...entry, side: 1 },
    { ...entry, side: -1 },
  ]);
  expect(ranks.range(0, 0).map((row) => row.side)).toEqual([1, -1]);
  expect(ranks.next(0, 0, 10).map((row) => row.side)).toEqual([1, -1]);
});

it('compares closes in common seconds', () => {
  const { bars } = openStorage(':memory:');
  const bar = (ts: number, close: number) => ({ ts, open: close, high: close, low: close, close });
  bars.add(0, [bar(0, 100), bar(1000, 101), bar(2000, 102), bar(4000, 104)], []);
  bars.add(
    1,
    [bar(0, 103), bar(1000, 101.5), bar(2000, 101), bar(3000, 110), bar(4000, 104.5)],
    [],
  );
  expect(bars.closeDiffs(0, 1, 0, 5000)).toEqual([
    { refClose: 100, diff: 3 },
    { refClose: 101, diff: 0.5 },
    { refClose: 102, diff: -1 },
    { refClose: 104, diff: 0.5 },
  ]);
  expect(bars.closeDiffs(0, 1, 2000, 4000)).toEqual([{ refClose: 102, diff: -1 }]);
  expect(bars.closeDiffs(1, 0, 2000, 4000)).toEqual([{ refClose: 101, diff: 1 }]);
  // A long period with few common seconds keeps them all
  expect(bars.closeDiffs(0, 1, 0, 200_000_000)).toHaveLength(4);
});

it('keeps the common seconds of a quiet market in a long period', () => {
  const { bars } = openStorage(':memory:');
  const bar = (ts: number, close: number) => ({ ts, open: close, high: close, low: close, close });
  // Only odd seconds are common, which sampling by time with a step of whole even seconds would all miss.
  const times = [1000, 3000, 7000, 99_999_000];
  bars.add(
    0,
    times.map((ts) => bar(ts, 100)),
    [],
  );
  bars.add(
    1,
    times.map((ts) => bar(ts, 101)),
    [],
  );
  expect(bars.closeDiffs(0, 1, 0, 200_000_000)).toHaveLength(4);
});

it('keeps every common second of a quiet market next to a busy reference', () => {
  const { bars, transaction } = openStorage(':memory:');
  const bar = (ts: number, close: number) => ({ ts, open: close, high: close, low: close, close });
  // The reference has more bars than the cap, but the step comes from the quiet market: all its seconds stay.
  transaction(() => {
    bars.add(
      0,
      Array.from({ length: 50_001 }, (_, i) => bar(i * 1000, 100)),
      [],
    );
    bars.add(
      1,
      [1000, 3000, 7000, 49_999_000].map((ts) => bar(ts, 101)),
      [],
    );
  });
  expect(bars.closeDiffs(0, 1, 0, 200_000_000)).toEqual(Array(4).fill({ refClose: 100, diff: 1 }));
  expect(bars.closeDiffs(1, 0, 0, 200_000_000)).toEqual(Array(4).fill({ refClose: 101, diff: -1 }));
});

it('samples at most 50 000 common seconds evenly by count', () => {
  const { bars, transaction } = openStorage(':memory:');
  const bar = (ts: number, close: number) => ({ ts, open: close, high: close, low: close, close });
  // The fewest bars that cross the cap, added in one transaction: fast enough on a busy machine. Every fourth second
  // has no bar, so taking every n-th second by time would differ from taking every n-th bar.
  const count = 50_001;
  const tsOf = (i: number) => (i + Math.floor(i / 3)) * 1000;
  transaction(() => {
    bars.add(
      0,
      Array.from({ length: count }, (_, i) => bar(tsOf(i), i)),
      [],
    );
    bars.add(
      1,
      Array.from({ length: count }, (_, i) => bar(tsOf(i), i + 1)),
      [],
    );
  });
  // At the cap every common second is kept.
  const atCap = bars.closeDiffs(0, 1, 0, tsOf(50_000));
  expect(atCap).toHaveLength(50_000);
  expect(atCap.map(({ refClose }) => refClose).join()).toBe(
    Array.from({ length: 50_000 }, (_, i) => i).join(),
  );
  // One over it, every second bar from the first: 25 001 of them.
  const diffs = bars.closeDiffs(0, 1, 0, tsOf(count));
  expect(diffs).toHaveLength(25_001);
  expect(diffs.map(({ refClose }) => refClose).join()).toBe(
    Array.from({ length: 25_001 }, (_, i) => 2 * i).join(),
  );
  expect(diffs.every(({ diff }) => diff === 1)).toBe(true);
  // It inserts 100 000 bars: about 1 s alone, but over 5 s once when several suites ran on this machine at once.
}, 20_000);

it('empties the WAL file when the writer closes, though level workers still have the database open', () => {
  const { path, keep } = tempDatabase();
  const writer = keep(openStorage(path));
  const reader = keep(openStorage(path, { isReadOnly: true }));
  const trades = { firstId: 1, lastId: 5, fromTs: 100, toTs: 150 };
  writer.save(0, { bars: [], cells: [], series: [], ranks: [], trades }, undefined);
  expect(reader.segments.list(0)).toHaveLength(1);
  expect(statSync(`${path}-wal`).size).toBeGreaterThan(0);
  writer.close();
  expect(statSync(`${path}-wal`).size).toBe(0);
  expect(reader.segments.list(0)).toHaveLength(1);
});

it('waits at most 1 s for readers when it empties the WAL file, so that a stop stays fast', () => {
  const { path, keep } = tempDatabase();
  const exec = vi.spyOn(DatabaseSync.prototype, 'exec');
  onTestFinished(() => exec.mockRestore());
  const writer = keep(openStorage(path));
  // SQLite reports every pragma it is about to run on the connection.
  const pragmas: unknown[] = [];
  const connection = exec.mock.contexts[0] as DatabaseSync;
  connection.setAuthorizer((action, name, value) => {
    if (action === constants.SQLITE_PRAGMA) pragmas.push([name, value]);
    return constants.SQLITE_OK;
  });
  writer.close();
  expect(pragmas).toEqual([
    ['busy_timeout', '1000'],
    ['wal_checkpoint', 'TRUNCATE'],
  ]);
});
