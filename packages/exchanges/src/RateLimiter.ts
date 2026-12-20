import { setTimeout as sleep } from 'node:timers/promises';

/** Spaces requests evenly. All users of one limiter share the rate. */
export class RateLimiter {
	#intervalMs: number;
	#nextTs = 0;

	constructor(intervalMs: number) {
		this.#intervalMs = intervalMs;
	}

	async wait(): Promise<void> {
		const slot = Math.max(Date.now(), this.#nextTs);
		this.#nextTs = slot + this.#intervalMs;
		await sleep(Math.max(0, slot - Date.now()));
	}

	/** Holds new requests back when the exchange asks for it. */
	pause(ms: number) {
		this.#nextTs = Math.max(this.#nextTs, Date.now() + ms);
	}
}
