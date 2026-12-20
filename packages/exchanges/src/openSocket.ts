const SILENCE_MS = 15_000;
const MAX_DELAY_MS = 30_000;

type Handlers = { onMessage: (data: string) => void; onState: (isConnected: boolean) => void };

/** Keeps a WebSocket alive: reconnects with a growing random delay when it drops or goes silent. */
export function openSocket(url: string, { onMessage, onState }: Handlers): () => void {
	let socket: WebSocket | undefined;
	let timer: NodeJS.Timeout | undefined;
	let failures = 0;

	const connect = () => {
		const current = new WebSocket(url);
		const restart = () => {
			if (socket !== current) return;
			socket = undefined;
			current.close();
			onState(false);
			clearTimeout(timer);
			timer = setTimeout(connect, Math.random() * Math.min(MAX_DELAY_MS, 1000 * 2 ** failures++));
		};
		const expectMessage = () => {
			clearTimeout(timer);
			timer = setTimeout(restart, SILENCE_MS);
		};
		socket = current;
		expectMessage();
		current.onmessage = ({ data }) => {
			if (socket !== current) return;
			expectMessage();
			failures = 0;
			onState(true);
			onMessage(String(data));
		};
		current.onerror = restart;
		current.onclose = restart;
	};

	connect();
	return () => {
		const current = socket;
		socket = undefined;
		clearTimeout(timer);
		current?.close();
	};
}
