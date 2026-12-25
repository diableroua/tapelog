import { readFileSync } from 'node:fs';

/** A real exchange response saved in this folder. */
export const readFixture = <T>(name: string): T =>
  JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8')) as T;
