import { DatabaseSync } from 'node:sqlite';
import { openStorage, type Storage } from '@tapelog/engine';

/** How long closing waits for level workers in the middle of a read. */
const CLOSE_WAIT_MS = 1000;

/** Opens a database file. A read-only one, as the level workers use, is neither migrated nor written. */
export function openDatabase(path: string, { isReadOnly = false } = {}): Storage {
  const db = new DatabaseSync(path, { readOnly: isReadOnly });
  try {
    db.exec('PRAGMA busy_timeout = 5000;');
    if (isReadOnly) return openStorage(db, { isReadOnly });
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    return {
      ...openStorage(db),
      /**
       * SQLite empties the WAL file itself only when the last connection closes, and level workers still have theirs,
       * so the writer does it here. A read that outlasts the wait leaves the file: the next start goes on with it.
       */
      close() {
        try {
          db.exec(`PRAGMA busy_timeout = ${CLOSE_WAIT_MS}; PRAGMA wal_checkpoint(TRUNCATE);`);
        } finally {
          db.close();
        }
      },
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
