import { rmSync, statSync } from 'node:fs';
import { constants, DatabaseSync } from 'node:sqlite';
import { expect, it, onTestFinished, vi } from 'vitest';
import { tempDatabase } from '../testing/tempDatabase.ts';
import { openDatabase } from './openDatabase.ts';

it('opens a database read-only without changing its schema', () => {
  const { path, keep } = tempDatabase();
  keep(openDatabase(path)).close();
  const old = keep(new DatabaseSync(path));
  old.exec('PRAGMA user_version = 3');
  old.close();
  const reader = keep(openDatabase(path, { isReadOnly: true }));
  expect(reader.segments.list(0)).toEqual([]);
  expect(() => reader.segments.add(0, { firstId: 1, lastId: 1, fromTs: 0, toTs: 0 })).toThrow(
    /readonly/,
  );
  reader.close();
  expect(keep(new DatabaseSync(path)).prepare('PRAGMA user_version').get()).toEqual({
    user_version: 3,
  });
});

it('lets go of a database that it refuses', () => {
  const { path, keep } = tempDatabase();
  const newer = keep(new DatabaseSync(path));
  newer.exec('PRAGMA user_version = 999');
  newer.close();
  expect(() => keep(openDatabase(path))).toThrow('newer version');
  // Windows refuses to delete a file that is still open.
  expect(() => rmSync(path)).not.toThrow();
});

it('empties the WAL file when the writer closes, though level workers still have the database open', () => {
  const { path, keep } = tempDatabase();
  const writer = keep(openDatabase(path));
  const reader = keep(openDatabase(path, { isReadOnly: true }));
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
  const writer = keep(openDatabase(path));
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
