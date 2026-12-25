import { readFileSync } from 'node:fs';

/** A real exchange response or archive part saved in this folder, as text. */
export const readText = (name: string): string =>
  readFileSync(new URL(name, import.meta.url), 'utf8');

/** A real exchange response saved in this folder. */
export const readFixture = <T>(name: string): T => JSON.parse(readText(name)) as T;
