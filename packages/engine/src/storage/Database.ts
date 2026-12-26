import type { Connection, Statement, Value } from './Connection.ts';
import { MIGRATIONS } from './migrations.ts';

/** A connection with its statements kept and an up-to-date schema. A read-only one leaves the schema to the writer. */
export class Database {
  #connection: Connection;

  #statements = new Map<string, Statement>();

  #arrayStatements = new Map<string, Statement>();

  constructor(connection: Connection, isReadOnly = false) {
    this.#connection = connection;
    if (!isReadOnly) this.#migrate();
  }

  all<T>(sql: string, ...params: Value[]): T[] {
    return this.#prepare(sql).all(...params) as T[];
  }

  get<T>(sql: string, ...params: Value[]): T | undefined {
    return this.#prepare(sql).get(...params) as T | undefined;
  }

  /** Rows as arrays of values, one at a time: faster than objects for long reads. */
  arrays<T extends unknown[]>(sql: string, ...params: Value[]): Iterable<T> {
    let statement = this.#arrayStatements.get(sql);
    if (!statement) {
      statement = this.#connection.prepare(sql, { returnArrays: true });
      this.#arrayStatements.set(sql, statement);
    }
    return statement.iterate(...params) as Iterable<T>;
  }

  run(sql: string, ...params: Value[]) {
    return this.#prepare(sql).run(...params);
  }

  /** Saves everything or nothing. */
  transaction(work: () => void) {
    this.#connection.exec('BEGIN IMMEDIATE');
    try {
      work();
      this.#connection.exec('COMMIT');
    } catch (error) {
      if (this.#connection.isTransaction) this.#connection.exec('ROLLBACK');
      throw error;
    }
  }

  close() {
    this.#connection.close();
  }

  #prepare(sql: string): Statement {
    let statement = this.#statements.get(sql);
    if (!statement) this.#statements.set(sql, (statement = this.#connection.prepare(sql)));
    return statement;
  }

  #migrate() {
    const { user_version: version } = this.get<{ user_version: number }>('PRAGMA user_version')!;
    if (version > MIGRATIONS.length)
      throw new Error('The database was made by a newer version of Tapelog');
    for (let next = version; next < MIGRATIONS.length; next++) {
      this.transaction(() =>
        this.#connection.exec(`${MIGRATIONS[next]}; PRAGMA user_version = ${next + 1};`),
      );
    }
  }
}
