import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished } from 'vitest';

/**
 * A database path in a new temp folder. Handles passed to `keep` are closed before the folder is removed, even
 * when the test fails: an open database cannot be deleted on Windows, and that error would hide the failure.
 */
export function tempDatabase() {
  const dir = mkdtempSync(join(tmpdir(), 'tapelog-'));
  const closers: (() => unknown)[] = [];
  onTestFinished(async () => {
    for (const close of closers.reverse()) {
      try {
        await close();
      } catch {
        // closed by the test already
      }
    }
    rmSync(dir, { recursive: true, force: true });
  });
  const keep = <T extends { close: () => unknown }>(handle: T) => {
    closers.push(() => handle.close());
    return handle;
  };
  return { path: join(dir, 'test.db'), keep };
}
