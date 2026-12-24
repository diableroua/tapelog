const SILENCE_MS = 15_000;
const MAX_DELAY_MS = 30_000;
const PING_MS = 5000;

type Handlers = {
	/** Throw to restart the socket: the new connection then shows whether anything was lost. */
	onMessage: (data: string) => void;
	onState: (isConnected: boolean) => void;
	/**
	 * Called on every connection and reconnection, for example to subscribe. `restart` closes this connection and
	 * opens a new one, as a throw would; it does nothing once the connection is replaced.
	 */
	onOpen?: (send: (message: string) => void, restart: () => void) => void;
	/**
	 * True for the message that confirms the subscription. Until it comes, the connection is not reported as
	 * connected and the delay before the next one keeps growing: pongs do not show that trades will come.
	 * Without it, the first message counts.
	 */
	isSubscribed?: (data: string) => boolean;
	/** Sent every 5 s while the socket is open. The reply is passed to onMessage like any other message. */
	ping?: string;
};

/**
 * Keeps a WebSocket alive: reconnects with a growing random delay when it drops, goes silent or a handler throws.
 * A throw inside a WebSocket event handler would crash the service, so it is logged instead.
 */
export function openSocket(url: string, { onMessage, onState, onOpen, isSubscribed, ping }: Handlers): () => void {
	let socket: WebSocket | undefined;
	let timer: NodeJS.Timeout | undefined;
	let pinger: NodeJS.Timeout | undefined;
	let failures = 0;

	const connect = () => {
		const current = new WebSocket(url);
		let isConfirmed = false;
		const restart = () => {
			if (socket !== current) return;
			socket = undefined;
			current.close();
			onState(false);
			clearTimeout(timer);
			clearInterval(pinger);
			timer = setTimeout(connect, Math.random() * Math.min(MAX_DELAY_MS, 1000 * 2 ** failures++));
		};
		/** Trades may have been lost with the failed call, so the stream starts again on a new connection. */
		const safely = (what: string, run: () => void) => {
			try {
				run();
			} catch (error) {
				console.error(`${url}: ${what} failed`, error);
				restart();
			}
		};
		const expectMessage = () => {
			clearTimeout(timer);
			timer = setTimeout(restart, SILENCE_MS);
		};
		const confirm = (data: string) => {
			if (isConfirmed || !(isSubscribed?.(data) ?? true)) return;
			isConfirmed = true;
			failures = 0;
			onState(true);
		};
		socket = current;
		expectMessage();
		current.onopen = () => {
			if (socket !== current) return;
			const send = (message: string) => current.send(message);
			if (ping !== undefined) pinger = setInterval(send, PING_MS, ping);
			safely('subscribing', () => onOpen?.(send, restart));
		};
		// Any message, a pong too, shows that the connection is alive.
		current.onmessage = ({ data }) => {
			if (socket !== current) return;
			expectMessage();
			safely('reading a message', () => {
				const text = String(data);
				confirm(text);
				onMessage(text);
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
