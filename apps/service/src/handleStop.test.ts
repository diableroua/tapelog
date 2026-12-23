import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { handleStop } from './handleStop.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const timer = () => setInterval(() => {}, 500);

/** The parts of the service, each writing its step into `steps`; `failing` throws instead. */
function service(failing?: string) {
	const steps: string[] = [];
	const step = (name: string) => () => {
		steps.push(name);
		if (name === failing) throw new Error(`${name} failed`);
	};
	const handlers = new Map<string, () => void>();
	const parts = {
		recorder: { close: step('flush') },
		server: { close: step('server') },
		unlock: step('unlock'),
		exit: (code: number) => steps.push(`exit ${code}`),
		on: (signal: string, stop: () => void) => void handlers.set(signal, stop),
	};
	return { steps, handlers, parts };
}

it('saves the last trades before unlocking the database, then exits', () => {
	const { steps, parts } = service();
	handleStop({ ...parts, timer: timer() })();
	expect(steps).toEqual(['flush', 'server', 'unlock', 'exit 0']);
});

it('stops the regular flush, so nothing is saved after the final one', () => {
	const { steps, parts } = service();
	const timer = setInterval(() => steps.push('tick'), 500);
	handleStop({ ...parts, timer })();
	vi.advanceTimersByTime(2000);
	expect(steps).toEqual(['flush', 'server', 'unlock', 'exit 0']);
});

it('unlocks the database and exits even when a step fails', () => {
	for (const failing of ['flush', 'server']) {
		const { steps, parts } = service(failing);
		const stop = handleStop({ ...parts, timer: timer() });
		expect(stop).toThrow(`${failing} failed`);
		expect(steps[0]).toBe('flush');
		expect(steps.slice(-2)).toEqual(['unlock', 'exit 0']);
	}
});

it('does nothing on a second signal while stopping', () => {
	const { steps, handlers, parts } = service();
	handleStop({ ...parts, timer: timer() });
	handlers.get('SIGINT')!();
	handlers.get('SIGHUP')!();
	handlers.get('SIGINT')!();
	expect(steps).toEqual(['flush', 'server', 'unlock', 'exit 0']);
});

it('stops on Ctrl+C, a kill, Ctrl+Break and a closed console window', () => {
	// SIGBREAK and SIGHUP are what Windows sends for Ctrl+Break and a closed console.
	for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) {
		const { steps, handlers, parts } = service();
		handleStop({ ...parts, timer: timer() });
		expect([...handlers.keys()].sort()).toEqual(['SIGBREAK', 'SIGHUP', 'SIGINT', 'SIGTERM']);
		handlers.get(signal)!();
		expect(steps).toEqual(['flush', 'server', 'unlock', 'exit 0']);
	}
});
