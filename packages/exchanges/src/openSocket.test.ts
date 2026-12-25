import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openSocket } from './openSocket.ts';

/** Records what is sent and lets the test play the server. */
class FakeSocket {
  static all: FakeSocket[] = [];

  sent: string[] = [];

  isClosed = false;

  onopen: (() => void) | undefined;

  onmessage: ((event: { data: string }) => void) | undefined;

  onclose: ((event: { code: number; reason: string }) => void) | undefined;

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
  vi.spyOn(console, 'error').mockImplementation(() => {});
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
    name: 'Test BTC',
    onMessage: (data) => messages.push(data),
    onState: (isConnected) => states.push(isConnected),
    onOpen: (send) => send('subscribe'),
    ping: 'ping',
  });
  return { messages, states, close };
}
const latest = () => FakeSocket.all.at(-1)!;
const logged = () => vi.mocked(console.error).mock.calls.map(([line]) => String(line));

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

  first.onclose!({ code: 1006, reason: '' });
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
  openSocket('wss://test', { name: 'Test BTC', onMessage: () => {}, onState: () => {} });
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
    name: 'Test BTC',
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
  expect(log.mock.calls.map((args) => args.map(String))).toEqual([
    ['Test BTC: connection lost, reading a message failed', 'Error: cannot parse'],
    [expect.stringMatching(/^Test BTC: connected after [01] s without a connection$/)],
  ]);
});

it('restarts the socket when subscribing throws', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  openSocket('wss://test', {
    name: 'Test BTC',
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
    name: 'Test BTC',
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
    name: 'Test BTC',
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
    name: 'Test BTC',
    onMessage: () => {},
    onState: () => {},
    onOpen: (_, restartThis) => {
      restart = restartThis;
    },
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

/** Opens the latest socket and gives it a message, which confirms the connection. */
function answer() {
  latest().onopen!();
  latest().onmessage!({ data: 'pong' });
}

it('logs an outage once when it starts and once when it ends, however many attempts fail in between', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  open();
  answer();
  expect(logged()).toEqual([]);

  latest().onclose!({ code: 1006, reason: '' });
  // Attempts start 0.5 s, then 1, 2 and 4 s after the failure before them: 7.5 s in all.
  for (const delay of [500, 1000, 2000]) {
    await vi.advanceTimersByTimeAsync(delay);
    latest().onclose!({ code: 1006, reason: '' });
  }
  await vi.advanceTimersByTimeAsync(4000);
  expect(FakeSocket.all).toHaveLength(5);
  expect(logged()).toEqual(['Test BTC: connection lost, closed with code 1006']);
  answer();
  expect(logged().slice(1)).toEqual(['Test BTC: connected after 8 s without a connection']);

  // The next outage is a new one.
  latest().onclose!({ code: 1001, reason: 'going away' });
  expect(logged().slice(2)).toEqual([
    'Test BTC: connection lost, closed with code 1001 (going away)',
  ]);
});

it('logs a connection lost by silence', async () => {
  open();
  answer();
  await vi.advanceTimersByTimeAsync(15_000);
  expect(logged()).toEqual(['Test BTC: connection lost, nothing received for 15 s']);
});

it('counts an outage from the last message, not from when the silence was noticed', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  open();
  answer();
  await vi.advanceTimersByTimeAsync(5000);
  latest().onmessage!({ data: 'trade' });
  await vi.advanceTimersByTimeAsync(15_000 + 500); // noticed after 15 s, the next attempt starts 0.5 s later
  await vi.advanceTimersByTimeAsync(1500);
  answer();
  expect(logged().at(-1)).toBe('Test BTC: connected after 17 s without a connection');
});

it('counts the hours the PC slept, when timers stand still and the clock jumps', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  open();
  answer();
  vi.setSystemTime(Date.now() + 3 * 3600_000);
  latest().onclose!({ code: 1006, reason: '' });
  await vi.advanceTimersByTimeAsync(500);
  await vi.advanceTimersByTimeAsync(1500);
  answer();
  expect(logged()).toEqual([
    'Test BTC: connection lost, closed with code 1006',
    'Test BTC: connected after 10802 s without a connection',
  ]);
});

it('logs that the first connection fails, once, and when it succeeds', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  open();
  latest().onclose!({ code: 1006, reason: '' });
  await vi.advanceTimersByTimeAsync(500);
  await vi.advanceTimersByTimeAsync(15_000); // the second attempt gets no answer at all
  expect(logged()).toEqual(['Test BTC: not connected, closed with code 1006']);
  await vi.advanceTimersByTimeAsync(1000);
  answer();
  expect(logged().slice(1)).toEqual(['Test BTC: connected after 17 s without a connection']);
});

it('logs a refused subscription again only when its error changes', async () => {
  let error = 'busy';
  openSocket('wss://test', {
    name: 'Test BTC',
    onMessage: (data) => {
      if (data === 'refused') throw new Error(error);
    },
    onState: () => {},
    isSubscribed: (data) => data === 'ack',
  });
  for (const next of ['busy', 'unknown ticker', 'unknown ticker']) {
    latest().onmessage!({ data: 'refused' });
    await vi.advanceTimersByTimeAsync(8000);
    error = next;
  }
  latest().onmessage!({ data: 'refused' });
  expect(vi.mocked(console.error).mock.calls.map(([line, cause]) => [line, String(cause)])).toEqual(
    [
      ['Test BTC: not connected, reading a message failed', 'Error: busy'],
      ['Test BTC: not connected, reading a message failed', 'Error: unknown ticker'],
    ],
  );
  // Four refusals 8 s apart, and 8 s more: the time counts from the first one.
  await vi.advanceTimersByTimeAsync(8000);
  latest().onmessage!({ data: 'ack' });
  expect(logged().at(-1)).toBe('Test BTC: connected after 32 s without a connection');
});

it('says that the connector restarted a working connection', () => {
  let restart = () => {};
  openSocket('wss://test', {
    name: 'Test BTC',
    onMessage: () => {},
    onState: () => {},
    onOpen: (_, restartThis) => {
      restart = restartThis;
    },
  });
  answer();
  restart();
  expect(logged()).toEqual(['Test BTC: connection lost, restarted by the connector']);
});

it('logs nothing when it is closed on purpose', async () => {
  const { close } = open();
  answer();
  close();
  latest().onclose!({ code: 1000, reason: '' });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(logged()).toEqual([]);
});
