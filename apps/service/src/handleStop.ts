/** SIGBREAK is Ctrl+Break and SIGHUP a closed console window on Windows. */
export const STOP_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP'] as const;

interface Parts {
  timer: ReturnType<typeof setInterval>;
  chooser: { close: () => void };
  recorder: { close: () => void };
  server: { close: () => void };
  levels: { close: () => unknown };
  storage: { close: () => void };
  unlock: () => void;
  exit: (code: number) => void;
  on: (signal: (typeof STOP_SIGNALS)[number], stop: () => void) => void;
}

/**
 * Stops the service on any of the signals. Returns the stop function, which takes the exit code.
 * Once only: a second signal while stopping does nothing. A step that fails is logged and the others still run.
 * Synchronous and fast: Windows ends a closing console a few seconds after SIGHUP. So the level workers are only
 * told to stop, not awaited: that ends their reads, which would keep the database from emptying its WAL file.
 */
export function handleStop({
  timer,
  chooser,
  recorder,
  server,
  levels,
  storage,
  unlock,
  exit,
  on,
}: Parts) {
  let isStopping = false;
  const stop = (code = 0) => {
    if (isStopping) return;
    isStopping = true;
    clearInterval(timer);
    const steps = [
      () => chooser.close(),
      () => recorder.close(),
      () => server.close(),
      () => {
        void levels.close();
      },
      () => storage.close(),
      unlock,
    ];
    for (const step of steps) {
      try {
        step();
      } catch (error) {
        console.error('Stopping: a step failed', error);
      }
    }
    exit(code);
  };
  for (const signal of STOP_SIGNALS) on(signal, () => stop());
  return stop;
}
