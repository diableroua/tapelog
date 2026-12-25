import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const WEB = resolve(import.meta.dirname, '../../web');
const nextProgram = () => createRequire(`${WEB}/package.json`).resolve('next/dist/bin/next');

/** Runs a script as a child process that ends with this one. Its lines get the time as ours do. */
function run(program: string, args: string[], env: NodeJS.ProcessEnv, channel: 'ipc' | 'ignore') {
  const child = spawn(process.execPath, [program, ...args], {
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1', ...env },
    stdio: ['ignore', 'pipe', 'pipe', channel],
  });
  child.stdout!.pipe(process.stdout, { end: false });
  child.stderr!.pipe(process.stderr, { end: false });
  process.on('exit', () => child.kill());
  return child;
}

/** Builds the interface. `program` is another script in tests. */
export async function buildInterface(program = nextProgram()) {
  const [code] = (await once(run(program, ['build', WEB], {}, 'ignore'), 'exit')) as [
    number | null,
  ];
  if (code !== 0) throw new Error(`The interface could not be built (${code})`);
}

interface Options {
  port: number;
  serviceUrl: string;
  /** The script that serves the interface. Tests give another one. */
  program?: string;
  /** The interface listens. */
  onReady: () => void;
  /** The interface ended by itself, for example as its port is taken. */
  onExit: (code: number | null) => void;
}

/**
 * Runs the built interface as a process of its own, so that drawing pages never delays the trades. This process is
 * the parent: it has data to save when it stops, and the interface has none, so it can simply be ended, which on
 * Windows is all one process can do to another.
 */
export function startInterface({
  port,
  serviceUrl,
  program = nextProgram(),
  onReady,
  onExit,
}: Options) {
  // The channel closes even when this process is killed: see apps/web/src/instrumentation.ts.
  const web = run(
    program,
    ['start', WEB, '--hostname', '127.0.0.1', '--port', String(port)],
    { TAPELOG_SERVICE_URL: serviceUrl },
    'ipc',
  );
  // Sent by apps/web/src/instrumentation.ts.
  web.on('message', (message) => {
    if (message === 'ready') onReady();
  });
  web.on('exit', onExit);
}
