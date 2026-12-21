const SILENCE_MS = 15_000;
const MAX_DELAY_MS = 30_000;
const PING_MS = 5000;

type Handlers = {
	onMessage: (data: string) => void;
	onState: (isConnected: boolean) => void;
	/** Called on every connection and reconnection, for example to subscribe. */
	onOpen?: (send: (message: string) => void) => void;
	/** Sent every 5 s while the socket is open. The reply is passed to onMessage like any other message. */
	ping?: string;
};

/** Keeps a WebSocket alive: reconnects with a growing random delay when it drops or goes silent. */
export function openSocket(url: string, { onMessage, onState, onOpen, ping }: Handlers): () => void {
	let socket: WebSocket | undefined;
	let timer: NodeJS.Timeout | undefined;
	let pinger: NodeJS.Timeout | undefined;
	let failures = 0;

	/** A throw inside a WebSocket event handler would crash the service: one bad message must not stop the stream. */
	const safely = (what: string, run: () => void) => {
		try {
			run();
		} catch (error) {
			console.error(`${url}: ${what} failed`, error);
		}
	};

	const connect = () => {
		const current = new WebSocket(url);
		const restart = () => {
			if (socket !== current) return;
			socket = undefined;
			current.close();
			onState(false);
			clearTimeout(timer);
			clearInterval(pinger);
			timer = setTimeout(connect, Math.random() * Math.min(MAX_DELAY_MS, 1000 * 2 ** failures++));
		};
		const expectMessage = () => {
			clearTimeout(timer);
			timer = setTimeout(restart, SILENCE_MS);
		};
		socket = current;
		expectMessage();
		current.onopen = () => {
			if (socket !== current) return;
			const send = (message: string) => current.send(message);
			safely('subscribing', () => onOpen?.(send));
			if (ping !== undefined) pinger = setInterval(send, PING_MS, ping);
		};
		// Any message, a pong too, shows that the connection is alive.
		current.onmessage = ({ data }) => {
			if (socket !== current) return;
			expectMessage();
			failures = 0;
			safely('reading a message', () => {
				onState(true);
				onMessage(String(data));
			});
		};
		current.onerror = restart;
		current.onclose = restart;
	};

	connect();
	return () => {
		const current = socket;
		socket = undefined;
		clearTimeout(timer);
		clearInterval(pinger);
		current?.close();
	};
}
