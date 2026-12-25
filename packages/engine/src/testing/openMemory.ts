import { DatabaseSync } from 'node:sqlite';
import { openStorage } from '../storage/index.ts';

/** A new database in memory. */
export const openMemory = () => openStorage(new DatabaseSync(':memory:'));
