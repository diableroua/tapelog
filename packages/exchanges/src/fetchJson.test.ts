import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { settle } from './fakeTime.ts';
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
	expect(await settle(fetchJson(URL, init, { name: 'Test', limiter: new RateLimiter(100) }))).toEqual({ a: 1 });
	expect(fetch).toHaveBeenCalledWith(URL, expect.objectContaining({ ...init, signal: expect.any(AbortSignal) }));
});

it('tries again after a server error or a network error, waiting longer each time', async () => {
	const { times } = serve(
		() => new Response(null, { status: 503 }),
		() => {
			throw new TypeError('fetch failed');
		},
		() => Response.json([1]),
	);
	expect(await settle(fetchJson(URL, undefined, { name: 'Test', limiter: new RateLimiter(100) }))).toEqual([1]);
	expect(times).toEqual([0, 2000, 6000]);
});

it('gives up after the last attempt with its error', async () => {
	const { fetch } = serve(() => new Response(null, { status: 503 }));
	const request = fetchJson(URL, undefined, { name: 'Test', limiter: new RateLimiter(100), attempts: 3 });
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
	expect(await settle(fetchJson(URL, undefined, { name: 'Test', limiter, pauseMs: 5000 }))).toBe('ok');
	// The pause starts at the answer and is longer than the delay before the next attempt.
	expect(times).toEqual([0, 30_000, 35_000]);
});

it('treats a busy answer as a 429 and tries again', async () => {
	const limiter = new RateLimiter(100);
	const { times } = serve(
		() => Response.json({ code: '50013' }),
		() => Response.json({ code: '0' }),
	);
	const isBusy = ({ code }: { code: string }) => code === '50013';
	const request = fetchJson(URL, undefined, { name: 'Test', limiter, pauseMs: 5000, isBusy });
	expect(await settle(request)).toEqual({ code: '0' });
	expect(times).toEqual([0, 5000]);
});
