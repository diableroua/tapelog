import { basename, dirname, extname, join } from 'node:path';

/** The layout file beside a database, named after it: a test database keeps a layout of its own. */
export const layoutPathOf = (dbPath: string) =>
  join(dirname(dbPath), `${basename(dbPath, extname(dbPath))}.layout.json`);
