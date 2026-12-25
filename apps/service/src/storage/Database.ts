import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import { MIGRATIONS } from './migrations.ts';

/** How long closing waits for level workers in the middle of a read. */
const CLOSE_WAIT_MS = 1000;

/** SQLite with prepared statements and an up-to-date schema. A read-only one leaves the schema to the writer. */
export class Database {
  #db: DatabaseSync;

  #isReadOnly: boolean;

  #statements = new Map<string, StatementSync>();

  #arrayStatements = new Map<string, StatementSync>();

  constructor(path: string, isReadOnly = false) {
    this.#isReadOnly = isReadOnly;
    this.#db = new DatabaseSync(path, { readOnly: isReadOnly });
    try {
      this.#db.exec('PRAGMA busy_timeout = 5000;');
      if (isReadOnly) return;
      this.#db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
      this.#migrate();
    } catch (error) {
      this.#db.close();
      throw error;
    }
  }

  all<T>(sql: string, ...params: SQLInputValue[]): T[] {
    return this.#prepare(sql).all(...params) as T[];
  }

  get<T>(sql: string, ...params: SQLInputValue[]): T | undefined {
    return this.#prepare(sql).get(...params) as T | undefined;
  }

  /** Rows as arrays of values, one at a time: faster than objects for long reads. */
  arrays<T extends unknown[]>(sql: string, ...params: SQLInputValue[]): Iterable<T> {
    let statement = this.#arrayStatements.get(sql);
    if (!statement) {
      statement = this.#db.prepare(sql);
      statement.setReturnArrays(true);
      this.#arrayStatements.set(sql, statement);
    }
    return statement.iterate(...params) as Iterable<T>;
  }

  run(sql: string, ...params: SQLInputValue[]) {
    return this.#prepare(sql).run(...params);
  }

  /** Saves everything or nothing. */
  transaction(work: () => void) {
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      work();
      this.#db.exec('COMMIT');
    } catch (error) {
      if (this.#db.isTransaction) this.#db.exec('ROLLBACK');
      throw error;
    }
  }

  /**
   * SQLite empties the WAL file itself only when the last connection closes, and level workers still have theirs,
   * so the writer does it here. A read that outlasts the wait leaves the file: the next start goes on with it.
   */
  close() {
    try {
      if (this.#isReadOnly) return;
      this.#db.exec(`PRAGMA busy_timeout = ${CLOSE_WAIT_MS}; PRAGMA wal_checkpoint(TRUNCATE);`);
    } finally {
      this.#db.close();
    }
  }

  #prepare(sql: string): StatementSync {
    let statement = this.#statements.get(sql);
    if (!statement) this.#statements.set(sql, (statement = this.#db.prepare(sql)));
    return statement;
  }

  #migrate() {
    const { user_version: version } = this.#db.prepare('PRAGMA user_version').get() as {
      user_version: number;
    };
    if (version > MIGRATIONS.length)
      throw new Error('The database was made by a newer version of Tapelog');
    for (let next = version; next < MIGRATIONS.length; next++) {
      this.transaction(() =>
        this.#db.exec(`${MIGRATIONS[next]}; PRAGMA user_version = ${next + 1};`),
      );
    }
  }
}
