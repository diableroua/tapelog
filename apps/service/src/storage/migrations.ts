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
];
