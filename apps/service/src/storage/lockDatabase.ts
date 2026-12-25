import { DatabaseSync } from 'node:sqlite';

/**
 * Makes sure that one process writes to a database: two would count every trade twice.
 * The system drops the lock when the process ends, even after a crash. Returns the release function.
 */
export function lockDatabase(path: string): () => void {
  const lock = new DatabaseSync(`${path}.lock`);
  try {
    lock.exec('BEGIN EXCLUSIVE');
  } catch (error) {
    lock.close();
    throw new Error(`Another Tapelog is already using ${path}`, { cause: error });
  }
  return () => lock.close();
}
