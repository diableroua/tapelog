import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { liveStream } from './liveStream';

class FakeSource {
  static readonly CLOSED = 2;

  static opened: FakeSource[] = [];

  readyState = 0;

  onopen = () => {};

  onerror = () => {};

  onmessage = (_: { data: string }) => {};

  constructor() {
    FakeSource.opened.push(this);
  }

  close() {
    this.readyState = FakeSource.CLOSED;
  }

  fail(readyState: number) {
    this.readyState = readyState;
    this.onerror();
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeSource.opened = [];
  vi.stubGlobal('EventSource', FakeSource);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('connects again after an error answer, which the browser does not do itself', () => {
  const stop = liveStream.subscribe(() => {});
  const [first] = FakeSource.opened;
  first!.onopen();
  expect(liveStream.state.online).toBe(true);
  first!.fail(0); // the connection was lost: the browser is connecting again
  vi.advanceTimersByTime(10_000);
  expect(liveStream.state.online).toBe(false);
  expect(FakeSource.opened).toHaveLength(1);
  first!.fail(FakeSource.CLOSED);
  vi.advanceTimersByTime(3000);
  expect(FakeSource.opened).toHaveLength(2);
  const { connections } = liveStream.state;
  FakeSource.opened[1]!.onopen();
  expect(liveStream.state).toMatchObject({ online: true, connections: connections + 1 });
  stop();
  expect(FakeSource.opened[1]!.readyState).toBe(FakeSource.CLOSED);
});

it('does not connect again when nothing shows live data any more', () => {
  const stop = liveStream.subscribe(() => {});
  FakeSource.opened[0]!.fail(FakeSource.CLOSED);
  stop();
  vi.advanceTimersByTime(10_000);
  expect(FakeSource.opened).toHaveLength(1);
});

it('tells a report of no markets from none yet', () => {
  const stop = liveStream.subscribe(() => {});
  FakeSource.opened[0]!.onopen();
  expect(liveStream.state.isReported).toBe(false);
  FakeSource.opened[0]!.onmessage({ data: JSON.stringify({ status: [], series: [] }) });
  expect(liveStream.state.isReported).toBe(true);
  stop();
});
