import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openSocket } from './openSocket.ts';

/** Records what is sent and lets the test play the server. */
class FakeSocket {
	static all: FakeSocket[] = [];
	sent: string[] = [];
	isClosed = false;
	onopen: (() => void) | undefined;
	onmessage: ((event: { data: string }) => void) | undefined;
	onerror: (() => void) | undefined;
	onclose: (() => void) | undefined;

	constructor() {
		FakeSocket.all.push(this);
	}
	send(message: string) {
		this.sent.push(message);
	}
	close() {
		this.isClosed = true;
	}
}

beforeEach(() => {
	FakeSocket.all = [];
	vi.useFakeTimers();
	vi.stubGlobal('WebSocket', FakeSocket);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function open() {
	const messages: string[] = [];
	const states: boolean[] = [];
	const close = openSocket('wss://test', {
		onMessage: (data) => messages.push(data),
		onState: (isConnected) => states.push(isConnected),
		onOpen: (send) => send('subscribe'),
		ping: 'ping',
	});
	return { messages, states, close };
}
const latest = () => FakeSocket.all.at(-1)!;

it('subscribes on every connection and pings every 5 s while open', async () => {
	const { states, close } = open();
	const first = latest();
	expect(first.sent).toEqual([]);
	first.onopen!();
	expect(first.sent).toEqual(['subscribe']);
	for (let i = 0; i < 4; i++) {
		await vi.advanceTimersByTimeAsync(5000);
		first.onmessage!({ data: 'pong' });
	}
	expect(first.sent).toEqual(['subscribe', 'ping', 'ping', 'ping', 'ping']);

	first.onclose!();
	expect(states.at(-1)).toBe(false);
	await vi.advanceTimersByTimeAsync(1000); // the first delay is below 1 s
	expect(FakeSocket.all).toHaveLength(2);
	const second = latest();
	second.onopen!();
	await vi.advanceTimersByTimeAsync(5000);
	expect(second.sent).toEqual(['subscribe', 'ping']);
	expect(first.sent).toHaveLength(5); // the old socket is not pinged any more

	close();
	expect(second.isClosed).toBe(true);
	await vi.advanceTimersByTimeAsync(60_000);
	expect(second.sent).toHaveLength(2);
	expect(FakeSocket.all).toHaveLength(2);
});

it('counts pongs as traffic and reconnects after 15 s of silence', async () => {
	const { messages, states } = open();
	const first = latest();
	first.onopen!();
	for (let i = 0; i < 5; i++) {
		await vi.advanceTimersByTimeAsync(10_000);
		first.onmessage!({ data: 'pong' });
	}
	expect(FakeSocket.all).toHaveLength(1);
	expect(messages).toEqual(['pong', 'pong', 'pong', 'pong', 'pong']);
	expect(states).toEqual([true]);

	await vi.advanceTimersByTimeAsync(15_000);
	expect(first.isClosed).toBe(true);
	expect(states.at(-1)).toBe(false);
	await vi.advanceTimersByTimeAsync(1000); // the first delay is below 1 s
	expect(FakeSocket.all).toHaveLength(2);
	latest().onopen!();
	expect(latest().sent).toEqual(['subscribe']);
});

it('sends nothing without onOpen and ping', async () => {
	openSocket('wss://test', { onMessage: () => {}, onState: () => {} });
	latest().onopen!();
	await vi.advanceTimersByTimeAsync(10_000);
	latest().onmessage!({ data: 'trade' });
	expect(latest().sent).toEqual([]);
});

it('logs an error of a handler and restarts the socket, so that the new one shows what was lost', async () => {
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	const messages: string[] = [];
	const states: boolean[] = [];
	openSocket('wss://test', {
		onMessage: (data) => {
			if (data === 'bad') throw new Error('cannot parse');
			messages.push(data);
		},
		onState: (isConnected) => states.push(isConnected),
	});
	const first = latest();
	first.onopen!();
	first.onmessage!({ data: 'good' });
	expect(() => first.onmessage!({ data: 'bad' })).not.toThrow();
	expect(first.isClosed).toBe(true);
	expect(states).toEqual([true, false]);
	first.onmessage!({ data: 'late' }); // the old socket is not read any more
	await vi.advanceTimersByTimeAsync(1000);
	expect(FakeSocket.all).toHaveLength(2);
	latest().onmessage!({ data: 'next' });
	expect(messages).toEqual(['good', 'next']);
	expect(log.mock.calls.map(([, error]) => String(error))).toEqual(['Error: cannot parse']);
});

it('restarts the socket when subscribing throws', async () => {
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	openSocket('wss://test', {
		onMessage: () => {},
		onState: () => {},
		onOpen: () => {
			throw new Error('cannot subscribe');
		},
	});
	expect(() => latest().onopen!()).not.toThrow();
	expect(latest().isClosed).toBe(true);
	expect(log.mock.calls.map(([, error]) => String(error))).toEqual(['Error: cannot subscribe']);
});

it('is connected only from the message that confirms the subscription', async () => {
	const states: boolean[] = [];
	openSocket('wss://test', {
		onMessage: () => {},
		onState: (isConnected) => states.push(isConnected),
		onOpen: (send) => send('subscribe'),
		isSubscribed: (data) => data === 'ack',
		ping: 'ping',
	});
	latest().onopen!();
	await vi.advanceTimersByTimeAsync(5000);
	latest().onmessage!({ data: 'pong' });
	expect(states).toEqual([]);
	latest().onmessage!({ data: 'ack' });
	latest().onmessage!({ data: 'trade' });
	expect(states).toEqual([true]);
});

it('waits longer before each new connection while subscriptions fail, even when pongs come', async () => {
	vi.spyOn(console, 'error').mockImplementation(() => {});
	vi.spyOn(Math, 'random').mockReturnValue(0.99);
	openSocket('wss://test', {
		onMessage: (data) => {
			if (data === 'refused') throw new Error('subscribe failed');
		},
		onState: () => {},
		isSubscribed: (data) => data === 'ack',
	});
	for (const delay of [990, 1980, 3960]) {
		latest().onmessage!({ data: 'pong' });
		latest().onmessage!({ data: 'refused' });
		const count = FakeSocket.all.length;
		await vi.advanceTimersByTimeAsync(delay - 1);
		expect(FakeSocket.all).toHaveLength(count);
		await vi.advanceTimersByTimeAsync(1);
		expect(FakeSocket.all).toHaveLength(count + 1);
	}
});

it('gives onOpen a restart that replaces only its own connection', async () => {
	let restart = () => {};
	openSocket('wss://test', {
		onMessage: () => {},
		onState: () => {},
		onOpen: (_, restartThis) => void (restart = restartThis),
	});
	const first = latest();
	first.onopen!();
	const restartFirst = restart;
	restartFirst();
	expect(first.isClosed).toBe(true);
	await vi.advanceTimersByTimeAsync(1000);
	expect(FakeSocket.all).toHaveLength(2);
	latest().onopen!();
	restartFirst();
	expect(latest().isClosed).toBe(false);
});
