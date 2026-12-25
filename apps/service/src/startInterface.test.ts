import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { buildInterface } from './startInterface.ts';

vi.setConfig({ testTimeout: 20_000 }); // starts processes, slow while the whole suite runs

const MODULE = pathToFileURL(join(import.meta.dirname, 'startInterface.ts')).href;
const PROGRAM = join(import.meta.dirname, 'testing/fakeInterface.ts');
/**
 * A service in a process of its own, as the interface has to end with it. It ends when its input does. Any input runs
 * what it does at its exit, and it lives on.
 */
const SERVICE = `const { startInterface } = await import(${JSON.stringify(MODULE)});
startInterface({
  port: Number(process.argv[1]),
  serviceUrl: 'http://127.0.0.1:1',
  program: ${JSON.stringify(PROGRAM)},
  onReady: () => console.log('ready'),
  onExit: (code) => console.log('exit', code),
});
process.stdin.on('data', () => process.emit('exit', 0)).on('end', () => process.exit());`;

/** Starts the service and waits for its interface to connect to a port the system picked. */
async function start() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const service = spawn(
    process.execPath,
    ['--input-type=module', '-e', SERVICE, '--', String(port)],
    { stdio: ['pipe', 'pipe', 'inherit'] },
  );
  let printed = '';
  service.stdout.on('data', (chunk) => {
    printed += String(chunk);
  });
  const [web] = (await once(server, 'connection')) as [Socket];
  onTestFinished(() => {
    service.stdin.end();
    web.destroy();
    server.close();
  });
  web.on('error', () => {}); // a killed process resets its connection on Windows
  const ended = new Promise((done) => {
    web.on('close', done);
  });
  const [greeting] = (await once(web, 'data')) as [Buffer];
  /** Tells the interface what to do, and waits until the service says something. */
  const tell = async (command: string) => {
    const said = once(service.stdout, 'data');
    web.write(command);
    await said;
  };
  return { port, service, ended, tell, started: String(greeting), printed: () => printed };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

it('waits for the build of the interface, and fails when it does', async () => {
  vi.stubEnv('BUILD_CODE', '0');
  await buildInterface(PROGRAM);
  vi.stubEnv('BUILD_CODE', '2');
  await expect(buildInterface(PROGRAM)).rejects.toThrow('The interface could not be built (2)');
});

it('starts the interface on 127.0.0.1 only, with the address of the service', async () => {
  const { port, started } = await start();
  expect(JSON.parse(started)).toEqual({
    args: [
      'start',
      resolve(import.meta.dirname, '../../web'),
      '--hostname',
      '127.0.0.1',
      '--port',
      String(port),
    ],
    TAPELOG_SERVICE_URL: 'http://127.0.0.1:1',
    NEXT_TELEMETRY_DISABLED: '1',
  });
});

it('tells when the interface listens, and when it ends', async () => {
  const { tell, printed } = await start();
  await tell('ready');
  expect(printed()).toBe('ready\n');
  await tell('exit');
  expect(printed()).toBe('ready\nexit 3\n');
});

it('does not take an interface that ends at once, as its port is taken, for a ready one', async () => {
  const { tell, printed } = await start();
  await tell('exit');
  expect(printed()).toBe('exit 3\n');
});

it('ends the interface with the service', async () => {
  const { service, ended } = await start();
  service.stdin.end();
  await ended;
});

it('ends the interface itself, as only Windows ends the children of a process that is gone', async () => {
  const { service, ended } = await start();
  service.stdin.write('exit');
  await ended;
  expect(service.exitCode).toBe(null); // still running
});
