import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RateLimiter } from './RateLimiter.ts';

const mock = vi.hoisted(() => ({ waits: [] as number[] }));
vi.mock('node:timers/promises', () => ({ setTimeout: async (ms: number) => void mock.waits.push(ms) }));

beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => vi.useRealTimers());

it('spaces requests and respects a pause', async () => {
	const limiter = new RateLimiter(600);
	await Promise.all([limiter.wait(), limiter.wait(), limiter.wait()]);
	limiter.pause(5000);
	await limiter.wait();
	expect(mock.waits).toEqual([0, 600, 1200, 5000]);
});
