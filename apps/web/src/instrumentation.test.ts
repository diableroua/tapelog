import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it, onTestFinished, vi } from 'vitest';

vi.setConfig({ testTimeout: 20_000 }); // starts a process, slow while the whole suite runs

const MODULE = pathToFileURL(join(import.meta.dirname, 'instrumentation.ts')).href;
/** A server that would run for ever. */
const SERVER = `const { register } = await import(${JSON.stringify(MODULE)});
register();
setInterval(() => {}, 1 << 30);`;

it('tells the service that it runs, and ends when the service is gone', async () => {
  const web = spawn(process.execPath, ['--input-type=module', '-e', SERVER], {
    env: { ...process.env, NEXT_RUNTIME: 'nodejs' },
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
  onTestFinished(() => {
    web.kill();
  });
  const [message] = (await once(web, 'message')) as [unknown];
  expect(message).toBe('ready');
  web.disconnect(); // the channel closes like this also when the service is killed
  expect(await once(web, 'exit')).toEqual([0, null]);
});
