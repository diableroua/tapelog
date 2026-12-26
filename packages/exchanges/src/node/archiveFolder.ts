import { openAsBlob } from 'node:fs';
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ArchiveFiles } from '../archive/ArchiveFiles.ts';

/** Archives in a folder, which is made at the first download. */
export function archiveFolder(dir: string): ArchiveFiles {
  const pathOf = (name: string) => join(dir, name);
  return {
    names: () => readdir(dir).catch(() => []),
    open: async (name) => openAsBlob(pathOf(name)),
    async write(name, body) {
      await mkdir(dir, { recursive: true });
      await writeFile(pathOf(name), body);
    },
    rename: (from, to) => rename(pathOf(from), pathOf(to)),
    // On Windows a file can be busy for a moment until a failed read closes it: rm retries only with `recursive`,
    // which works on a file too.
    delete: (name) => rm(pathOf(name), { force: true, recursive: true, maxRetries: 5 }),
  };
}
