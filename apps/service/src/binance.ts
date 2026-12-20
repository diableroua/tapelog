import type { Trade } from '@tapelog/core';

const REST = 'https://fapi.binance.com/fapi/v1/aggTrades';
const STREAM = 'wss://fstream.binance.com/market/stream?streams=';
/** Weight 20 per request: 100 requests use 2000 of the 2400 allowed per minute. */
const REST_INTERVAL_MS = 600;
const SILENCE_MS = 15_000;

type RawTrade = { a: number; p: string; q: string; T: number; m: boolean };
/** m: the buyer was the maker, so the aggressor sold. */
export const parseTrade = (raw: RawTrade): Trade => ({
	id: raw.a,
	ts: raw.T,
	price: Number(raw.p),
	qty: Number(raw.q),
	side: raw.m ? -1 : 1,
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
let nextSlot = 0;

/** Up to 1000 trades starting from an id. The request rate is shared by all markets. */
export async function fetchTrades(symbol: string, fromId: number): Promise<Trade[]> {
	for (let attempt = 1; ; attempt++) {
		const slot = Math.max(Date.now(), nextSlot);
		nextSlot = slot + REST_INTERVAL_MS;
		await sleep(slot - Date.now());
		try {
			const res = await fetch(`${REST}?symbol=${symbol}&fromId=${fromId}&limit=1000`, {
				signal: AbortSignal.timeout(20_000),
			});
			if (res.status === 429 || res.status === 418) {
				nextSlot = Date.now() + 1000 * Number(res.headers.get('retry-after') ?? 60);
			}
			if (!res.ok) throw new Error(`Binance REST ${res.status}`);
			return ((await res.json()) as RawTrade[]).map(parseTrade);
		} catch (error) {
			if (attempt === 5) throw error;
			await sleep(1000 * 2 ** attempt);
		}
	}
}

/** Keeps one live stream for all symbols and reconnects when it drops or goes silent. */
export function openStream(
	symbols: string[],
	onTrade: (symbol: string, trade: Trade) => void,
	onState: (connected: boolean) => void,
): () => void {
	const url = STREAM + symbols.map((s) => `${s.toLowerCase()}@aggTrade`).join('/');
	let stopped = false;
	let attempt = 0;
	let socket: WebSocket;
	let timer: NodeJS.Timeout;

	const connect = () => {
		const current = new WebSocket(url);
		socket = current;
		const watch = () => {
			clearTimeout(timer);
			timer = setTimeout(reconnect, SILENCE_MS);
		};
		const reconnect = () => {
			if (stopped || socket !== current) return;
			clearTimeout(timer);
			onState(false);
			socket = undefined!;
			current.close();
			timer = setTimeout(connect, Math.random() * Math.min(30_000, 1000 * 2 ** attempt++));
		};
		watch();
		current.onmessage = ({ data }) => {
			if (socket !== current) return;
			watch();
			const raw = (JSON.parse(String(data)) as { data: RawTrade & { s: string } }).data;
			onState(true);
			attempt = 0;
			onTrade(raw.s, parseTrade(raw));
		};
		current.onerror = reconnect;
		current.onclose = reconnect;
	};
	connect();
	return () => {
		stopped = true;
		clearTimeout(timer);
		socket?.close();
	};
}
