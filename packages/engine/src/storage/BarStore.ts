import type { Bar, Cell } from '@tapelog/core';
import type { Database } from './Database.ts';

const FIELDS = 'ts, open, high, low, close';

/**
 * An implementation limit, not a metric parameter: common seconds compared in a long period.
 * Enough for a median, and a week of every second takes too long to read.
 */
const MAX_DIFFS = 50_000;

export interface LevelVolume {
  level: number;
  buyUsd: number;
  sellUsd: number;
  trades: number;
  recentUsd: number;
}

export interface CloseDiff {
  refClose: number;
  diff: number;
}

/** The second in which older trades meet stored newer ones. hasOpen: the older ones include its first trade. */
export interface Join {
  ts: number;
  hasOpen: boolean;
}

/** Prices by second and volume by minute and level. Parts of one second or minute are added up. */
export class BarStore {
  #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  /** Bars normally come in time order. `join` marks the one whose later trades were stored first. */
  add(market: number, bars: Bar[], cells: Cell[], join?: Join) {
    for (const { ts, open, high, low, close } of bars) {
      this.#db.run(
        `INSERT INTO bars VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET
          high = max(high, excluded.high), low = min(low, excluded.low),
          open = iif(?, excluded.open, open), close = iif(?, close, excluded.close)`,
        ...[market, ts, open, high, low, close],
        ...[Number(ts === join?.ts && join.hasOpen), Number(ts === join?.ts)],
      );
    }
    for (const { minute, level, buyUsd, sellUsd, trades } of cells) {
      this.#db.run(
        `INSERT INTO cells VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET
          buyUsd = buyUsd + excluded.buyUsd, sellUsd = sellUsd + excluded.sellUsd, trades = trades + excluded.trades`,
        ...[market, minute, level, buyUsd, sellUsd, trades],
      );
    }
  }

  /** In time order. A week of a busy market is over half a million bars: rows as arrays are read several times faster. */
  range(market: number, fromTs: number, toTs: number): Bar[] {
    const rows = this.#db.arrays<[number, number, number, number, number]>(
      `SELECT ${FIELDS} FROM bars WHERE market = ? AND ts >= ? AND ts < ? ORDER BY ts`,
      ...[market, fromTs, toTs],
    );
    return Array.from(rows, ([ts, open, high, low, close]) => ({ ts, open, high, low, close }));
  }

  /** The earlier of the first bar and the first minute of cells. */
  firstTs(market: number): number | undefined {
    const row = this.#db.get<{ ts: number | null }>(
      `SELECT min(ts) AS ts FROM (SELECT min(ts) AS ts FROM bars WHERE market = ?
        UNION ALL SELECT min(minute) FROM cells WHERE market = ?)`,
      ...[market, market],
    );
    return row?.ts ?? undefined;
  }

  /** Deletes bars and minutes of cells that start from fromTs, included, to toTs, not included. */
  deleteRange(market: number, fromTs: number, toTs: number) {
    const range = [market, fromTs, toTs];
    this.#db.run('DELETE FROM bars WHERE market = ? AND ts >= ? AND ts < ?', ...range);
    this.#db.run('DELETE FROM cells WHERE market = ? AND minute >= ? AND minute < ?', ...range);
  }

  /** The first bar starting at or after ts. */
  next(market: number, ts: number): Bar | undefined {
    return this.#db.get(
      `SELECT ${FIELDS} FROM bars WHERE market = ? AND ts >= ? ORDER BY ts LIMIT 1`,
      market,
      ts,
    );
  }

  /** The close of the last bar from fromTs to toTs, both included. */
  lastClose(market: number, fromTs: number, toTs: number): number | undefined {
    const bar = this.#db.get<Pick<Bar, 'close'>>(
      'SELECT close FROM bars WHERE market = ? AND ts >= ? AND ts <= ? ORDER BY ts DESC LIMIT 1',
      ...[market, fromTs, toTs],
    );
    return bar?.close;
  }

  /**
   * The market's close minus the reference close in seconds where both have a bar, in time order.
   * Seconds are taken from the market with fewer bars, every n-th of them when there are more than MAX_DIFFS:
   * a quiet market keeps all its common seconds, and joining only the taken ones keeps a long period fast.
   */
  closeDiffs(ref: number, market: number, fromTs: number, toTs: number): CloseDiff[] {
    const [refBars, marketBars] = [ref, market].map((id) => this.#count(id, fromTs, toTs)) as [
      number,
      number,
    ];
    const isRefFewer = refBars <= marketBars;
    const [taken, other] = isRefFewer ? [ref, market] : [market, ref];
    const every = Math.max(Math.ceil(Math.min(refBars, marketBars) / MAX_DIFFS), 1);
    const rows = this.#db.arrays<[number, number]>(
      `SELECT taken.close, other.close FROM (
        SELECT ts, close, row_number() OVER (ORDER BY ts) - 1 AS i FROM bars WHERE market = ? AND ts >= ? AND ts < ?
      ) taken JOIN bars other ON other.market = ? AND other.ts = taken.ts
      WHERE taken.i % ? = 0 ORDER BY taken.ts`,
      ...[taken, fromTs, toTs, other, every],
    );
    return Array.from(rows, ([takenClose, otherClose]) => {
      const [refClose, marketClose] = isRefFewer
        ? [takenClose, otherClose]
        : [otherClose, takenClose];
      return { refClose, diff: marketClose - refClose };
    });
  }

  #count(market: number, fromTs: number, toTs: number): number {
    const row = this.#db.get<{ bars: number }>(
      'SELECT count(*) AS bars FROM bars WHERE market = ? AND ts >= ? AND ts < ?',
      ...[market, fromTs, toTs],
    );
    return row!.bars;
  }

  /** Volume by level from the highest, `factor` base levels in each. */
  volumes(market: number, fromTs: number, toTs: number, factor: number): LevelVolume[] {
    return this.#db.all(
      `SELECT CAST(level / ? AS INTEGER) AS level, sum(buyUsd) AS buyUsd, sum(sellUsd) AS sellUsd,
        sum(trades) AS trades, sum(CASE WHEN minute >= ? THEN buyUsd + sellUsd ELSE 0 END) AS recentUsd
      FROM cells WHERE market = ? AND minute >= ? AND minute < ? GROUP BY 1 ORDER BY 1 DESC`,
      ...[factor, (fromTs + toTs) / 2, market, fromTs, toTs],
    );
  }
}
