import { useEffect, useRef, useState } from 'preact/hooks';

type State<T> = { key: string; data?: T; error?: string };

/** Repeats a request. A new key starts over, a failure keeps the last data. */
export function usePolling<T>(load: () => Promise<T>, everyMs: number, key: string): Omit<State<T>, 'key'> {
	const [state, setState] = useState<State<T>>({ key });
	const latestLoad = useRef(load);
	latestLoad.current = load;

	useEffect(() => {
		let timer: ReturnType<typeof setTimeout>;
		let isActive = true;
		const run = async () => {
			try {
				const data = await latestLoad.current();
				if (isActive) setState({ key, data });
			} catch (error) {
				if (isActive) setState((old) => ({ ...(old.key === key ? old : { key }), error: String(error) }));
			}
			if (isActive) timer = setTimeout(run, everyMs);
		};
		void run();
		return () => {
			isActive = false;
			clearTimeout(timer);
		};
	}, [key, everyMs]);

	return state.key === key ? state : {};
}
