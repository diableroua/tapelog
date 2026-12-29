/** Each entry moves the schema one version up. Never edit an entry that has been used: add a new one. */
export const MIGRATIONS = [
  // 1. IF NOT EXISTS accepts databases created before versions were counted.
  `CREATE TABLE IF NOT EXISTS segments (
    market INTEGER, fromId INTEGER, toId INTEGER, fromTs INTEGER, toTs INTEGER, PRIMARY KEY (market, fromId)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS bars (
    market INTEGER, ts INTEGER, open REAL, high REAL, low REAL, close REAL, PRIMARY KEY (market, ts)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS cells (
    market INTEGER, minute INTEGER, level INTEGER, buyUsd REAL, sellUsd REAL, trades INTEGER,
    PRIMARY KEY (market, minute, level)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS series (
    market INTEGER, knownTs INTEGER, side INTEGER, startTs INTEGER, priceBefore REAL, lastPrice REAL, usd REAL,
    trades INTEGER, effectBps REAL, sizeRank REAL, efficiency REAL, label TEXT,
    ret10 REAL, ret60 REAL, ret300 REAL, revertedTs INTEGER, settled INTEGER DEFAULT 0,
    PRIMARY KEY (market, knownTs, side)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS unsettled ON series (market, knownTs) WHERE settled = 0;
  CREATE TABLE IF NOT EXISTS rankLog (
    market INTEGER, knownTs INTEGER, side INTEGER, size INTEGER, effect INTEGER, sizeClass INTEGER,
    PRIMARY KEY (market, knownTs, side)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS marks (
    id INTEGER PRIMARY KEY, market INTEGER, ts INTEGER, price REAL, direction INTEGER
  )`,
  // 2. Trade ids may be text and need not be consecutive, so segments get their own id.
  `ALTER TABLE segments RENAME TO oldSegments;
  CREATE TABLE segments (id INTEGER PRIMARY KEY, market INTEGER, firstId, lastId, fromTs INTEGER, toTs INTEGER);
  INSERT INTO segments (market, firstId, lastId, fromTs, toTs)
    SELECT market, fromId, toId, fromTs, toTs FROM oldSegments ORDER BY market, fromId;
  DROP TABLE oldSegments`,
  // 3. Recorded tickers are chosen by the user. The first two were built in.
  `CREATE TABLE markets (
    id INTEGER PRIMARY KEY, exchange TEXT, type TEXT, symbol TEXT, contractUsd REAL, tickSize REAL, baseStep REAL,
    recorded INTEGER DEFAULT 1, UNIQUE (exchange, type, symbol)
  );
  INSERT INTO markets (id, exchange, type, symbol, tickSize, baseStep) VALUES
    (0, 'Binance', 'usdm', 'BTCUSDT', 0.1, 10), (1, 'Binance', 'usdm', 'ETHUSDT', 0.01, 0.5)`,
  // 4. Several exchanges: contracts are counted in each exchange's own unit, and tickers are matched by coin.
  // Only Binance was recorded before, so the coin is the symbol without its delivery date and dollar quote.
  `ALTER TABLE markets RENAME COLUMN contractUsd TO contractSize;
  ALTER TABLE markets ADD COLUMN base TEXT;
  UPDATE markets SET base = CASE WHEN instr(symbol, '_') > 0 THEN substr(symbol, 1, instr(symbol, '_') - 1) ELSE symbol END;
  UPDATE markets SET base = CASE
    WHEN base GLOB '*FDUSD' THEN substr(base, 1, length(base) - 5)
    WHEN base GLOB '*USD[TC1]' THEN substr(base, 1, length(base) - 4)
    WHEN base GLOB '*USD' THEN substr(base, 1, length(base) - 3)
    ELSE base
  END`,
  // 5. Results of marks outlive the prices: a JSON list of three moves, unknown ones null. NULL while not kept.
  'ALTER TABLE marks ADD COLUMN moves TEXT',
  // 6. A ticker can be stored in several units of its coin. A new table, as SQLite cannot change what is unique.
  `ALTER TABLE markets RENAME TO oldMarkets;
  CREATE TABLE markets (
    id INTEGER PRIMARY KEY, exchange TEXT, type TEXT, symbol TEXT, scale REAL NOT NULL DEFAULT 1, base TEXT,
    contractSize REAL, tickSize REAL, baseStep REAL, recorded INTEGER DEFAULT 1,
    UNIQUE (exchange, type, symbol, scale)
  );
  INSERT INTO markets (id, exchange, type, symbol, base, contractSize, tickSize, baseStep, recorded)
    SELECT id, exchange, type, symbol, base, contractSize, tickSize, baseStep, recorded FROM oldMarkets;
  DROP TABLE oldMarkets`,
  // 7. Coins recorded by their turnover. belowMs is NULL while a coin is not below the lower limit.
  // USD-M tickers were chosen by hand before. Those of other exchanges than Binance can be another asset with the name
  // of a coin, so they stop. They start again with the first check that can read the lists of Binance and of their
  // exchange, when their coin is chosen and their price is near.
  `CREATE TABLE coins (base TEXT PRIMARY KEY, belowMs INTEGER, checkedTs INTEGER NOT NULL) WITHOUT ROWID;
  UPDATE markets SET recorded = 0 WHERE type = 'usdm' AND exchange <> 'Binance'`,
  // 8. Only USD-M is recorded. Nothing is deleted: the prices of the stopped tickers age out as those of any stopped
  // ticker, and the cleaning keeps the results of their marks first. The marks are the user's own history and stay.
  `UPDATE markets SET recorded = 0 WHERE type <> 'usdm'`,
];
