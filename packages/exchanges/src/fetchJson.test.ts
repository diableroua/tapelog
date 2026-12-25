import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { settle } from './testing/fakeTime.ts';
import { fetchJson } from './fetchJson.ts';
import { RateLimiter } from './RateLimiter.ts';

const URL = 'https://example.com/api';

beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Answers the requests in order, the last answer for the rest, and records when each request was made. */
function serve(...answers: (() => Response)[]) {
  const times: number[] = [];
  const fetch = vi.fn(async () => {
    times.push(Date.now() - 1_000_000);
    return (answers.length > 1 ? answers.shift()! : answers[0]!)();
  });
  vi.stubGlobal('fetch', fetch);
  return { fetch, times };
}

it('gives the JSON answer, passing the request options on', async () => {
  const { fetch } = serve(() => Response.json({ a: 1 }));
  const init = { method: 'POST', body: '{"type":"meta"}' };
  expect(
    await settle(fetchJson(URL, init, { name: 'Test', limiter: new RateLimiter(100) })),
  ).toEqual({ a: 1 });
  expect(fetch).toHaveBeenCalledWith(
    URL,
    expect.objectContaining({ ...init, signal: expect.any(AbortSignal) }),
  );
});

it('tries again after a server error or a network error, waiting longer each time', async () => {
  const { times } = serve(
    () => new Response(null, { status: 503 }),
    () => {
      throw new TypeError('fetch failed');
    },
    () => Response.json([1]),
  );
  expect(
    await settle(fetchJson(URL, undefined, { name: 'Test', limiter: new RateLimiter(100) })),
  ).toEqual([1]);
  expect(times).toEqual([0, 2000, 6000]);
});

it('gives up after the last attempt with its error', async () => {
  const { fetch } = serve(() => new Response(null, { status: 503 }));
  const request = fetchJson(URL, undefined, {
    name: 'Test',
    limiter: new RateLimiter(100),
    attempts: 3,
  });
  await expect(settle(request)).rejects.toThrow('Test 503');
  expect(fetch).toHaveBeenCalledTimes(3);
});

it('holds back every request of the limiter when the exchange says it is asked too often', async () => {
  const limiter = new RateLimiter(100);
  const { times } = serve(
    () => new Response(null, { status: 429, headers: { 'retry-after': '30' } }),
    () => new Response(null, { status: 429 }),
    () => Response.json('ok'),
  );
  expect(await settle(fetchJson(URL, undefined, { name: 'Test', limiter, pauseMs: 5000 }))).toBe(
    'ok',
  );
  // The pause starts at the answer and is longer than the delay before the next attempt.
  expect(times).toEqual([0, 30_000, 35_000]);
});

it('tries a busy answer again, holding requests back like a 429 only when the rate is exceeded', async () => {
  const busyOf = ({ code }: { code: string }) =>
    code === '0' ? undefined : (code as 'rate' | 'busy');
  const ask = (...codes: string[]) => {
    const served = serve(...codes.map((code) => () => Response.json({ code })));
    const request = fetchJson(URL, undefined, {
      name: 'Test',
      limiter: new RateLimiter(100),
      pauseMs: 30_000,
      busyOf,
    });
    return { ...served, request };
  };
  const rate = ask('rate', '0');
  expect(await settle(rate.request)).toEqual({ code: '0' });
  expect(rate.times).toEqual([0, 30_000]);
  const busy = ask('busy', '0');
  expect(await settle(busy.request)).toEqual({ code: '0' });
  const [first, second] = busy.times;
  // Only the delay before the next attempt.
  expect(second! - first!).toBe(2000);
});

it('makes 5 attempts by default, 2, 4, 8 and 16 s apart, then gives up', async () => {
  const { times } = serve(() => new Response(null, { status: 503 }));
  const request = fetchJson(URL, undefined, { name: 'Test', limiter: new RateLimiter(100) });
  await expect(settle(request)).rejects.toThrow('Test 503');
  // The default of fetchJson (docs/tests.md, gap 20): the delays double from 2 s, as retry.ts says.
  // Delays 2 + 4 + 8 + 16 s, counted from each failed attempt: 0, 2, 6, 14, 30 s.
  expect(times).toEqual([0, 2000, 6000, 14_000, 30_000]);
});
