import { mkdirSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { startService } from './startService.ts';
import { lockDatabase, openDatabase } from './storage/index.ts';

// Nothing of the service comes up here, even if the refusal is missing: the lock fails before an exchange is connected.
vi.mock('node:fs', async (original) => ({
  ...(await original<typeof import('node:fs')>()),
  mkdirSync: vi.fn(),
}));
vi.mock('./stampLines.ts');
vi.mock('./storage/index.ts', () => ({
  lockDatabase: vi.fn(() => {
    throw new Error('locked');
  }),
  openDatabase: vi.fn(),
}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('refuses a wrong turnover limit before it touches a database', async () => {
  vi.spyOn(process, 'on').mockReturnThis(); // its handlers would stay in the test process
  vi.stubEnv('TAPELOG_COIN_IN_USD', 'abc');
  await expect(startService({ port: 0, origins: [] })).rejects.toThrow('TAPELOG_COIN_IN_USD');
  expect(mkdirSync).not.toHaveBeenCalled();
  expect(lockDatabase).not.toHaveBeenCalled();
  expect(openDatabase).not.toHaveBeenCalled();
});
