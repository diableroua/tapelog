/** SIGBREAK is Ctrl+Break and SIGHUP a closed console window on Windows. */
export const STOP_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP'] as const;

type Parts = {
	timer: ReturnType<typeof setInterval>;
	recorder: { close: () => void };
	server: { close: () => void };
	unlock: () => void;
	exit: (code: number) => void;
	on: (signal: (typeof STOP_SIGNALS)[number], stop: () => void) => void;
};

/**
 * Stops the service on any of the signals. Returns the stop function.
 * Once only: a second signal while stopping does nothing. The database is unlocked whatever fails.
 * Synchronous and fast: Windows ends a closing console a few seconds after SIGHUP. Exiting ends the level workers.
 */
export function handleStop({ timer, recorder, server, unlock, exit, on }: Parts) {
	let isStopping = false;
	const stop = () => {
		if (isStopping) return;
		isStopping = true;
		try {
			clearInterval(timer);
			recorder.close();
			server.close();
		} finally {
			unlock();
			exit(0);
		}
	};
	for (const signal of STOP_SIGNALS) on(signal, stop);
	return stop;
}
