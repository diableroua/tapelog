import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { tempDatabase } from '../testing/tempDatabase.ts';
import { lockDatabase } from './lockDatabase.ts';

it('lets only one process use a database', () => {
  const { path, keep } = tempDatabase();
  const first = keep({ close: lockDatabase(path) });
  expect(() => keep({ close: lockDatabase(path) })).toThrow('already using');
  first.close();
  keep({ close: lockDatabase(path) });
});

it('frees a database when the process that locked it is killed', async () => {
  const { path, keep } = tempDatabase();
  const module = pathToFileURL(join(import.meta.dirname, 'lockDatabase.ts')).href;
  const code = `const { lockDatabase } = await import(${JSON.stringify(module)});
lockDatabase(process.argv[1]);
process.stdout.write('locked');
setInterval(() => {}, 1 << 30);`;
  const writer = spawn(process.execPath, ['--input-type=module', '-e', code, path], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exited = once(writer, 'exit');
  keep({
    close: () => {
      writer.kill();
      return exited;
    },
  });
  const [said] = (await once(writer.stdout, 'data')) as [Buffer];
  expect(said.toString()).toBe('locked');
  expect(() => keep({ close: lockDatabase(path) })).toThrow('already using');
  writer.kill(); // no chance to unlock: the system drops the lock
  await exited;
  keep({ close: lockDatabase(path) });
});
