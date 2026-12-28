import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { handleStop } from './handleStop.ts';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const ALL = ['chooser', 'flush', 'server', 'levels', 'database', 'unlock', 'exit 0'];
const timer = () => setInterval(() => {}, 500);

/** The parts of the service, each writing its step into `steps`; `failing` throws instead. */
function service(failing?: string) {
  const steps: string[] = [];
  const step = (name: string) => () => {
    steps.push(name);
    if (name === failing) throw new Error(`${name} failed`);
  };
  const handlers = new Map<string, (signal?: unknown) => void>();
  const parts = {
    chooser: { close: step('chooser') },
    recorder: { close: step('flush') },
    server: { close: step('server') },
    levels: { close: step('levels') },
    storage: { close: step('database') },
    unlock: step('unlock'),
    exit: (code: number) => steps.push(`exit ${code}`),
    on: (signal: string, stop: () => void) => {
      handlers.set(signal, stop);
    },
  };
  return { steps, handlers, parts };
}

it('saves the last trades, stops the readers, closes the database, unlocks it and exits', () => {
  const { steps, parts } = service();
  handleStop({ ...parts, timer: timer() })();
  expect(steps).toEqual(ALL);
});

it('stops the regular flush, so nothing is saved after the final one', () => {
  const { steps, parts } = service();
  const ticking = setInterval(() => steps.push('tick'), 500);
  handleStop({ ...parts, timer: ticking })();
  vi.advanceTimersByTime(2000);
  expect(steps).toEqual(ALL);
});

it('logs a step that fails and still does the others', () => {
  for (const failing of ALL.slice(0, -1)) {
    const { steps, parts } = service(failing);
    vi.mocked(console.error).mockClear();
    handleStop({ ...parts, timer: timer() })();
    expect(steps).toEqual(ALL);
    expect(vi.mocked(console.error).mock.calls.map(([, error]) => String(error))).toEqual([
      `Error: ${failing} failed`,
    ]);
  }
});

it('exits with the code given when it is not stopped by a signal', () => {
  const { steps, parts } = service();
  handleStop({ ...parts, timer: timer() })(1);
  expect(steps).toEqual([...ALL.slice(0, -1), 'exit 1']);
});

it('exits without waiting for the level workers to end', () => {
  const { steps, parts } = service();
  const levels = { close: () => new Promise(() => {}) };
  handleStop({ ...parts, levels, timer: timer() })();
  expect(steps.at(-1)).toBe('exit 0');
});

it('does nothing on a second signal while stopping', () => {
  const { steps, handlers, parts } = service();
  handleStop({ ...parts, timer: timer() });
  handlers.get('SIGINT')!();
  handlers.get('SIGHUP')!();
  handlers.get('SIGINT')!();
  expect(steps).toEqual(ALL);
});

it('stops on Ctrl+C, a kill, Ctrl+Break and a closed console window', () => {
  // SIGBREAK and SIGHUP are what Windows sends for Ctrl+Break and a closed console.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) {
    const { steps, handlers, parts } = service();
    handleStop({ ...parts, timer: timer() });
    expect([...handlers.keys()].sort()).toEqual(['SIGBREAK', 'SIGHUP', 'SIGINT', 'SIGTERM']);
    handlers.get(signal)!(signal); // Node passes the name of the signal
    expect(steps).toEqual(ALL);
  }
});
