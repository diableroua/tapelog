import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { openMemory } from '../testing/openMemory.ts';
import { MIGRATIONS } from './migrations.ts';
import { openStorage } from './Storage.ts';

it('upgrades a database made before versions were counted', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE segments (
      market INTEGER, fromId INTEGER, toId INTEGER, fromTs INTEGER, toTs INTEGER, PRIMARY KEY (market, fromId)
    ) WITHOUT ROWID; INSERT INTO segments VALUES (0, 10, 20, 100, 200), (0, 30, 40, 300, 400)`);
  // The second opening finds it up to date.
  for (let i = 0; i < 2; i++) {
    expect(openStorage(db).segments.list(0)).toEqual([
      { id: 1, firstId: 10, lastId: 20, fromTs: 100, toTs: 200 },
      { id: 2, firstId: 30, lastId: 40, fromTs: 300, toTs: 400 },
    ]);
  }
});

/** A database left by the version that recorded only Binance, holding the given extra tickers. */
function makeVersion3(values: string) {
  const db = new DatabaseSync(':memory:');
  for (const migration of MIGRATIONS.slice(0, 3)) db.exec(migration);
  db.exec(`INSERT INTO markets (id, exchange, type, symbol, contractUsd, tickSize, baseStep) VALUES ${values};
    PRAGMA user_version = 3`);
  return db;
}

const userVersion = (db: DatabaseSync) =>
  (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;

it('leaves the schema of a read-only database as it is', () => {
  const db = makeVersion3(`(2, 'Binance', 'coinm', 'BTCUSD_PERP', 100, 0.1, 10)`);
  expect(openStorage(db, { isReadOnly: true }).segments.list(0)).toEqual([]);
  expect(userVersion(db)).toBe(3);
});

it('leaves a database at its old version when a step of an upgrade fails', () => {
  const db = makeVersion3(`(2, 'Binance', 'coinm', 'BTCUSD_PERP', 100, 0.1, 10)`);
  // Step 4 renames contractUsd, then fails to add a column that is already there.
  db.exec('ALTER TABLE markets ADD COLUMN base TEXT');
  expect(() => openStorage(db)).toThrow(/duplicate column name: base/);
  expect(userVersion(db)).toBe(3);
  const columns = (db.prepare('PRAGMA table_info(markets)').all() as { name: string }[]).map(
    ({ name }) => name,
  );
  expect(columns).toContain('contractUsd');
  expect(columns).not.toContain('contractSize');
});

it('gives the tickers of a version 3 database their coin and keeps contract sizes', () => {
  const db = makeVersion3(`(2, 'Binance', 'coinm', 'BTCUSD_PERP', 100, 0.1, 10)`);
  openStorage(db);
  // From the table, as the COIN-M ticker is not recorded after the upgrade.
  const stored = db.prepare(
    'SELECT id, exchange, type, symbol, base, contractSize, tickSize, baseStep FROM markets ORDER BY id',
  );
  expect(stored.all().map((row) => Object.values(row))).toEqual([
    [0, 'Binance', 'usdm', 'BTCUSDT', 'BTC', null, 0.1, 10],
    [1, 'Binance', 'usdm', 'ETHUSDT', 'ETH', null, 0.01, 0.5],
    [2, 'Binance', 'coinm', 'BTCUSD_PERP', 'BTC', 100, 0.1, 10],
  ]);
});

it('finds the coin behind every dollar quote of a version 3 database', () => {
  const symbols = ['BTCFDUSD', 'ETHUSDC', 'SOLUSD1', 'ETHUSD_270326', '1000PEPEUSDT', 'USDCUSDT'];
  const db = makeVersion3(
    symbols.map((symbol, i) => `(${i + 2}, 'Binance', 'usdm', '${symbol}', null, 1, 1)`).join(),
  );
  const storage = openStorage(db);
  const bases = storage.markets.list().map((market) => market.base);
  expect(bases).toEqual(['BTC', 'ETH', 'BTC', 'ETH', 'SOL', 'ETH', '1000PEPE', 'USDC']);
});

it('keeps the marks of a version 4 database, their results not kept yet', () => {
  const db = new DatabaseSync(':memory:');
  for (const migration of MIGRATIONS.slice(0, 4)) db.exec(migration);
  db.exec(`INSERT INTO marks (id, market, ts, price, direction) VALUES (7, 1, 500, 100.5, -1);
    PRAGMA user_version = 4`);
  expect(openStorage(db).marks.list(1)).toEqual([
    { id: 7, market: 1, ts: 500, price: 100.5, direction: -1, moves: null },
  ]);
  expect(userVersion(db)).toBe(8);
});

it('keeps the tickers of a version 5 database with their data, each in the unit of its exchange', () => {
  const db = new DatabaseSync(':memory:');
  for (const migration of MIGRATIONS.slice(0, 5)) db.exec(migration);
  // The two built-in tickers, and a stopped one whose id does not follow them.
  db.exec(`INSERT INTO markets (id, exchange, type, symbol, base, contractSize, tickSize, baseStep, recorded)
      VALUES (5, 'OKX', 'usdm', 'PEPE-USDT-SWAP', 'PEPE', 10000000, 1e-10, 1e-9, 0);
    INSERT INTO segments (id, market, firstId, lastId, fromTs, toTs) VALUES (3, 0, 10, 20, 100, 200), (4, 5, 'a', 'b', 300, 400);
    INSERT INTO marks (id, market, ts, price, direction, moves) VALUES (7, 0, 500, 100.5, -1, NULL), (8, 5, 600, 0.5, 1, '[1,null,2]');
    PRAGMA user_version = 5`);
  const storage = openStorage(db);
  expect(userVersion(db)).toBe(8);

  const row = { exchange: 'Binance', type: 'usdm', contractSize: null, recorded: 1, scale: 1 };
  const btc = { ...row, id: 0, symbol: 'BTCUSDT', base: 'BTC', tickSize: 0.1, baseStep: 10 };
  const eth = { ...row, id: 1, symbol: 'ETHUSDT', base: 'ETH', tickSize: 0.01, baseStep: 0.5 };
  const pepe = {
    ...{ id: 5, exchange: 'OKX', type: 'usdm', symbol: 'PEPE-USDT-SWAP', base: 'PEPE' },
    ...{ contractSize: 10_000_000, tickSize: 1e-10, baseStep: 1e-9, recorded: 0, scale: 1 },
  };
  const rows = db.prepare('SELECT * FROM markets ORDER BY id').all();
  expect(rows.map((stored) => ({ ...stored }))).toEqual([btc, eth, pepe]);
  expect(storage.markets.list().map(({ id, scale }) => [id, scale])).toEqual([
    [0, 1],
    [1, 1],
  ]);

  expect(storage.segments.list(0)).toEqual([
    { id: 3, firstId: 10, lastId: 20, fromTs: 100, toTs: 200 },
  ]);
  expect(storage.segments.list(5)).toEqual([
    { id: 4, firstId: 'a', lastId: 'b', fromTs: 300, toTs: 400 },
  ]);
  expect(storage.marks.list(0).map(({ id }) => id)).toEqual([7]);
  expect(storage.marks.list(5).map(({ id }) => id)).toEqual([8]);

  // Added again, the stopped ticker is found by its new key.
  const { id, type, recorded, ...ticker } = pepe;
  expect(storage.markets.add(ticker)).toBe(5);
  expect(storage.markets.list().map((market) => market.id)).toEqual([0, 1, 5]);
});

it('leaves only the USD-M tickers of Binance recorded in a database of version 6, and keeps all data', () => {
  const db = new DatabaseSync(':memory:');
  for (const migration of MIGRATIONS.slice(0, 6)) db.exec(migration);
  // Besides BTCUSDT and ETHUSDT of Binance USD-M, both recorded. The last value is whether it is recorded.
  db.exec(`INSERT INTO markets (id, exchange, type, symbol, scale, base, contractSize, tickSize, baseStep, recorded) VALUES
      (2, 'Binance', 'usdm', 'SOLUSDT', 1, 'SOL', NULL, 0.01, 0.01, 0),
      (3, 'OKX', 'usdm', 'BTC-USDT-SWAP', 1, 'BTC', 0.01, 0.1, 10, 1),
      (4, 'Bybit', 'usdm', 'BTCUSDT', 1, 'BTC', NULL, 0.1, 10, 1),
      (5, 'Bybit', 'usdm', 'ETHUSDT', 1, 'ETH', NULL, 0.01, 0.5, 0),
      (6, 'Hyperliquid', 'usdm', 'kPEPE', 1000, '1000PEPE', NULL, 1e-7, 1e-6, 1),
      (7, 'Binance', 'spot', 'BTCUSDT', 1, 'BTC', NULL, 0.01, 10, 1),
      (8, 'Binance', 'coinm', 'BTCUSD_PERP', 1, 'BTC', 100, 0.1, 10, 1),
      (9, 'Binance', 'coinm', 'ETHUSD_PERP', 1, 'ETH', 10, 0.01, 0.5, 0),
      (10, 'OKX', 'spot', 'BTC-USDT', 1, 'BTC', NULL, 0.1, 10, 1);
    INSERT INTO segments (id, market, firstId, lastId, fromTs, toTs) VALUES (1, 3, 'a', 'b', 100, 200);
    INSERT INTO bars (market, ts, open, high, low, close) VALUES (3, 0, 5, 7, 4, 6);
    INSERT INTO marks (id, market, ts, price, direction) VALUES (7, 3, 150, 6, -1);
    PRAGMA user_version = 6`);
  const rowsOf = (table: string) =>
    db
      .prepare(`SELECT * FROM ${table}`)
      .all()
      .map((row) => ({ ...row }));
  const tables = ['segments', 'bars', 'marks'];
  const before = tables.map(rowsOf);
  expect(before.map((rows) => rows.length)).toEqual([1, 1, 1]);
  const markets = rowsOf('markets');

  const { coins } = openStorage(db);
  expect(userVersion(db)).toBe(8);
  expect(coins.list()).toEqual([]);
  expect(tables.map(rowsOf)).toEqual(before);
  // Version 7 stops 3, 4 and 6, version 8 the spot and COIN-M ones.
  const stopped = [3, 4, 6, 7, 8, 10];
  expect(rowsOf('markets')).toEqual(
    markets.map((row) => (stopped.includes(row.id as number) ? { ...row, recorded: 0 } : row)),
  );
});

it('keeps every row of a version 5 database, those of tickers that the upgrade stops too', () => {
  // Rule: no stored row is lost at the upgrade.
  const db = new DatabaseSync(':memory:');
  for (const migration of MIGRATIONS.slice(0, 5)) db.exec(migration);
  // A row in each table for BTCUSDT, which goes on, for OKX, which stops, and for spot, stopped by the user.
  db.exec(`INSERT INTO markets (id, exchange, type, symbol, base, contractSize, tickSize, baseStep, recorded) VALUES
      (4, 'OKX', 'usdm', 'BTC-USDT-SWAP', 'BTC', 0.01, 0.1, 10, 1), (9, 'Binance', 'spot', 'BTCUSDT', 'BTC', NULL, 0.1, 10, 0)`);
  for (const id of [0, 4, 9]) {
    db.exec(`INSERT INTO segments (market, firstId, lastId, fromTs, toTs) VALUES (${id}, 'a', 'b', 100, 200);
      INSERT INTO bars (market, ts, open, high, low, close) VALUES (${id}, 0, 5, 7, 4, 6);
      INSERT INTO cells (market, minute, level, buyUsd, sellUsd, trades) VALUES (${id}, 0, 5, 10, 20, 3);
      INSERT INTO series (market, knownTs, side, startTs, usd) VALUES (${id}, 150, 1, 100, 30);
      INSERT INTO rankLog (market, knownTs, side, size, effect, sizeClass) VALUES (${id}, 150, 1, 2, 3, 0);
      INSERT INTO marks (market, ts, price, direction) VALUES (${id}, 150, 6, -1)`);
  }
  db.exec('PRAGMA user_version = 5');
  const tables = ['segments', 'bars', 'cells', 'series', 'rankLog', 'marks'];
  const rows = () => tables.map((table) => db.prepare(`SELECT * FROM ${table}`).all());
  const before = rows();
  expect(before.map(({ length }) => length)).toEqual([3, 3, 3, 3, 3, 3]);

  const { markets } = openStorage(db);
  expect(rows()).toEqual(before);
  expect(markets.ids()).toEqual([0, 1, 4, 9]);
  expect(markets.list().map(({ id }) => id)).toEqual([0, 1]);
});

it('stops the spot and COIN-M tickers of a version 7 database, and changes nothing else', () => {
  // Rule: no stored row is lost or changed by the upgrade, except `recorded` of spot and COIN-M tickers.
  const db = new DatabaseSync(':memory:');
  for (const migration of MIGRATIONS.slice(0, 7)) db.exec(migration);
  // BTCUSDT of Binance USD-M (0) is recorded, ETHUSDT (1) is stopped here. The last value is whether it is recorded.
  db.exec(`UPDATE markets SET recorded = 0 WHERE id = 1;
    INSERT INTO markets (id, exchange, type, symbol, scale, base, contractSize, tickSize, baseStep, recorded) VALUES
      (2, 'Binance', 'spot', 'BTCUSDT', 1, 'BTC', NULL, 0.01, 10, 1),
      (3, 'Binance', 'spot', 'ETHUSDT', 1, 'ETH', NULL, 0.01, 0.5, 0),
      (4, 'Binance', 'coinm', 'BTCUSD_PERP', 1, 'BTC', 100, 0.1, 10, 1),
      (5, 'Binance', 'coinm', 'ETHUSD_PERP', 1, 'ETH', 10, 0.01, 0.5, 0),
      (6, 'Hyperliquid', 'usdm', 'kPEPE', 1000, '1000PEPE', NULL, 1e-7, 1e-6, 1);
    INSERT INTO coins (base, belowMs, checkedTs) VALUES ('BTC', 0, 1000)`);
  const ids = [0, 1, 2, 3, 4, 5, 6];
  for (const id of ids) {
    db.exec(`INSERT INTO segments (market, firstId, lastId, fromTs, toTs) VALUES (${id}, 'a', 'b', 100, 200);
      INSERT INTO bars (market, ts, open, high, low, close) VALUES (${id}, 0, 5, 7, 4, 6);
      INSERT INTO cells (market, minute, level, buyUsd, sellUsd, trades) VALUES (${id}, 0, 5, 10, 20, 3);
      INSERT INTO series (market, knownTs, side, startTs, usd) VALUES (${id}, 150, 1, 100, 30);
      INSERT INTO rankLog (market, knownTs, side, size, effect, sizeClass) VALUES (${id}, 150, 1, 2, 3, 0);
      INSERT INTO marks (market, ts, price, direction, moves) VALUES (${id}, 150, 6, -1, '[1,null,2]')`);
  }
  db.exec('PRAGMA user_version = 7');
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all()
    .map(({ name }) => name as string);
  const rows = () =>
    Object.fromEntries(
      tables.map((table) => [
        table,
        db
          .prepare(`SELECT * FROM ${table}`)
          .all()
          .map((row) => ({ ...row })),
      ]),
    );
  const before = rows();
  expect(Object.entries(before).map(([table, { length }]) => [table, length])).toEqual([
    ['bars', 7],
    ['cells', 7],
    ['coins', 1],
    ['markets', 7],
    ['marks', 7],
    ['rankLog', 7],
    ['segments', 7],
    ['series', 7],
  ]);

  const { markets } = openStorage(db);
  expect(userVersion(db)).toBe(8);
  expect(markets.list().map(({ id }) => id)).toEqual([0, 6]);
  expect(markets.ids()).toEqual(ids);
  expect(rows()).toEqual({
    ...before,
    markets: before.markets!.map((row) =>
      [2, 4].includes(row.id as number) ? { ...row, recorded: 0 } : row,
    ),
  });
});

it('replaces the chosen coins, and tells a count of zero from none', () => {
  const { coins, close } = openMemory();
  coins.replace([
    { base: 'BTC', belowMs: null, checkedTs: 1000 },
    { base: 'OLD', belowMs: 500, checkedTs: 1000 },
  ]);
  const next = [
    { base: 'BTC', belowMs: 0, checkedTs: 2000 },
    { base: 'ETH', belowMs: null, checkedTs: 2000 },
  ];
  coins.replace(next);
  expect(coins.list()).toEqual(next);
  close();
});

it('keeps the chosen coins when they cannot be replaced', () => {
  const { coins, close } = openMemory();
  const kept = [{ base: 'BTC', belowMs: 5, checkedTs: 1000 }];
  coins.replace(kept);
  const coin = { base: 'ETH', belowMs: null, checkedTs: 2000 };
  expect(() => coins.replace([coin, coin])).toThrow(/UNIQUE/);
  expect(coins.list()).toEqual(kept);
  close();
});

it('keeps a ticker in two units apart, each with its id and base step', () => {
  const { markets, close } = openMemory();
  const ticker = {
    ...{ exchange: 'OKX', symbol: 'PEPE-USDT-SWAP', contractSize: 10 },
  };
  const own = { ...ticker, base: 'PEPE', scale: 1, tickSize: 1e-10, baseStep: 1e-9 };
  const inThousands = { ...ticker, base: '1000PEPE', scale: 1000, tickSize: 1e-7, baseStep: 1e-6 };
  expect([markets.add(own), markets.add(inThousands)]).toEqual([2, 3]);
  // The price has doubled since: another base step would be chosen now.
  expect(markets.add({ ...own, baseStep: 2e-9 })).toBe(2);
  expect(markets.add({ ...inThousands, baseStep: 2e-6 })).toBe(3);
  expect(markets.list().slice(2)).toMatchObject([
    { id: 2, ...own },
    { id: 3, ...inThousands },
  ]);
  expect([2, 3, 9].map((id) => markets.nameOf(id))).toEqual([
    'OKX PEPE-USDT-SWAP',
    'OKX PEPE-USDT-SWAP ×1000',
    undefined,
  ]);
  close();
});

/** A new database holding only the given rows of markets, none of them recorded. */
function storedMarkets(values: string) {
  const db = new DatabaseSync(':memory:');
  const storage = openStorage(db);
  db.exec(`DELETE FROM markets;
    INSERT INTO markets (id, exchange, type, symbol, scale, base, contractSize, tickSize, baseStep, recorded)
      VALUES ${values}`);
  const rows = () =>
    db
      .prepare('SELECT * FROM markets ORDER BY id')
      .all()
      .map((row) => ({ ...row }));
  return { markets: storage.markets, rows };
}

it('names a stored spot or COIN-M ticker with its type, so that it is not taken for a USD-M one', () => {
  const { markets } = storedMarkets(`
    (2, 'Binance', 'spot', 'BTCUSDT', 1, 'BTC', NULL, 0.01, 10, 0),
    (3, 'Binance', 'coinm', 'BTCUSD_PERP', 1, 'BTC', 100, 0.1, 10, 0),
    (4, 'Binance', 'usdm', 'BTCUSDT', 1, 'BTC', NULL, 0.1, 10, 0),
    (5, 'OKX', 'usdm', 'PEPE-USDT-SWAP', 1000, '1000PEPE', 10, 1e-7, 1e-6, 0)`);
  expect([2, 3, 4, 5].map((id) => markets.nameOf(id))).toEqual([
    'Binance spot BTCUSDT',
    'Binance coinm BTCUSD_PERP',
    'Binance BTCUSDT',
    'OKX PEPE-USDT-SWAP ×1000',
  ]);
});

it('stores a new ticker apart from stopped spot and COIN-M ones of the same symbol, which stay as they were', () => {
  const { markets, rows } = storedMarkets(`
    (2, 'Binance', 'spot', 'BTCUSDT', 1, 'BTC', NULL, 0.01, 10, 0),
    (3, 'Binance', 'coinm', 'BTCUSDT', 1, 'BTC', 100, 0.1, 10, 0)`);
  const others = rows();
  const ticker = { exchange: 'Binance', symbol: 'BTCUSDT', base: 'BTC', contractSize: null };
  const id = markets.add({ ...ticker, scale: 1, tickSize: 0.1, baseStep: 10 });
  expect([2, 3]).not.toContain(id);
  expect(rows()).toEqual([
    ...others,
    expect.objectContaining({ id, type: 'usdm', symbol: 'BTCUSDT', recorded: 1 }),
  ]);
  // Only the storage knows the column.
  expect(markets.list().map((market) => [market.id, 'type' in market])).toEqual([[id, false]]);
});

it('updates the coin of a ticker added again', () => {
  const { markets, close } = openMemory();
  const ticker = {
    exchange: 'Binance',
    symbol: 'BTCUSDT',
    contractSize: null,
    scale: 1,
  };
  const id = markets.add({ ...ticker, base: 'XBT', tickSize: 0.5, baseStep: 50 });
  expect(id).toBe(0);
  expect(markets.list()[0]).toMatchObject({ base: 'XBT', tickSize: 0.5, baseStep: 10 });
  close();
});

it('refuses a database of a newer version', () => {
  const newer = new DatabaseSync(':memory:');
  newer.exec('PRAGMA user_version = 999');
  expect(() => openStorage(newer)).toThrow('newer version');
});

it('leaves a segment as it is when the one to join it to is gone', () => {
  const { segments } = openMemory();
  const left = segments.add(0, { firstId: 1, lastId: 2, fromTs: 100, toTs: 200 });
  const right = { firstId: 3, lastId: 4, fromTs: 300, toTs: 400 };
  const rightId = segments.add(0, right);
  segments.cutBefore(0, 250); // a cleaning while the hole between them is filled
  segments.join(left, rightId);
  expect(segments.list(0)).toEqual([{ id: rightId, ...right }]);
});

it('extends and joins segments with text ids', () => {
  const { segments, close } = openMemory();
  const left = segments.add(0, { firstId: 'a', lastId: 'b', fromTs: 1, toTs: 2 });
  const right = segments.add(0, { firstId: 'x', lastId: 'y', fromTs: 5, toTs: 6 });
  segments.extend(left, 'w', 4);
  segments.join(left, right);
  expect(segments.list(0)).toEqual([{ id: right, firstId: 'a', lastId: 'y', fromTs: 1, toTs: 6 }]);
  close();
});

it('splits a segment between two of its trades, the earlier part keeping the id', () => {
  const { segments, close } = openMemory();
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
  const storage = openMemory();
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
  const storage = openMemory();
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

it('finds series exactly on the edge of a level', () => {
  const storage = openMemory();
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
  const { ranks } = openMemory();
  const entry = { knownTs: 1, size: 1, effect: 1, sizeClass: null };
  ranks.add(0, [
    { ...entry, side: 1 },
    { ...entry, side: -1 },
  ]);
  expect(ranks.range(0, 0).map((row) => row.side)).toEqual([1, -1]);
  expect(ranks.next(0, 0, 10).map((row) => row.side)).toEqual([1, -1]);
});

it('compares closes in common seconds', () => {
  const { bars } = openMemory();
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
  const { bars } = openMemory();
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
  const { bars, transaction } = openMemory();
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
  const { bars, transaction } = openMemory();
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
