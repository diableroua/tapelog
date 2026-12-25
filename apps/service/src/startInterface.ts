import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const WEB = resolve(import.meta.dirname, '../../web');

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
  program = createRequire(`${WEB}/package.json`).resolve('next/dist/bin/next'),
  onReady,
  onExit,
}: Options) {
  const web = spawn(
    process.execPath,
    [program, 'start', WEB, '--hostname', '127.0.0.1', '--port', String(port)],
    {
      env: { ...process.env, TAPELOG_SERVICE_URL: serviceUrl, NEXT_TELEMETRY_DISABLED: '1' },
      // Its lines get the time as ours do. The channel closes even when this process is killed: see
      // apps/web/src/instrumentation.ts.
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    },
  );
  web.stdout!.pipe(process.stdout, { end: false });
  web.stderr!.pipe(process.stderr, { end: false });
  // Sent by apps/web/src/instrumentation.ts.
  web.on('message', (message) => {
    if (message === 'ready') onReady();
  });
  web.on('exit', onExit);
  process.on('exit', () => web.kill());
}
