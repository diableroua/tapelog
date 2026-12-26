import type { ArchiveFiles } from '../archive/ArchiveFiles.ts';

const refuse = async () => {
  throw new Error('This test keeps no archives');
};

/** For tests: nothing is kept, and nothing touches the disk, so fake time can be moved on without waiting for it. */
export const noArchives: ArchiveFiles = {
  names: async () => [],
  open: refuse,
  write: refuse,
  rename: refuse,
  delete: async () => {},
};
