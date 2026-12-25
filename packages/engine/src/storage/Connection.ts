export type Value = number | string | null;

/** A prepared statement. Its rows are objects, or arrays of values when it was prepared so. */
export interface Statement {
  all(...params: Value[]): unknown[];
  /** The first row. */
  get(...params: Value[]): unknown;
  /** One row at a time. */
  iterate(...params: Value[]): Iterable<unknown>;
  run(...params: Value[]): { lastInsertRowid: number | bigint };
}

/** An open SQLite database, synchronous in the thread that owns it: a DatabaseSync of `node:sqlite` is one as it is. */
export interface Connection {
  /** Runs one or more statements without parameters. */
  exec(sql: string): void;
  prepare(sql: string, options?: { returnArrays: boolean }): Statement;
  readonly isTransaction: boolean;
  close(): void;
}
