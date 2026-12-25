import type { Trade } from '@tapelog/core';

/** A trade in the stream and in recentTrades. B: the aggressor bought, A: the aggressor sold (checked live). */
export interface RawTrade {
  coin: string;
  side: 'A' | 'B';
  px: string;
  sz: string;
  time: number;
  tid: number;
}

/** Sizes are in coins. */
export const parseTrade = ({ side, px, sz, time, tid }: RawTrade): Trade => ({
  id: tid,
  ts: time,
  price: Number(px),
  qty: Number(sz),
  side: side === 'B' ? 1 : -1,
});

interface Message {
  channel: string;
  data: unknown;
}
interface Answer {
  method: string;
  subscription: { coin: string };
}

/** True for the answer to a subscription or an unsubscription. */
export const isSubscriptionAnswer = (text: string) =>
  (JSON.parse(text) as Message).channel === 'subscriptionResponse';

/**
 * A stream message: `subscribed` is the coin of a subscription answer, and trades come with their coin. Pongs and
 * unsubscription answers give neither. Throws on an error message.
 */
export function readMessage(text: string): { subscribed?: string; coin?: string; trades: Trade[] } {
  const { channel, data } = JSON.parse(text) as Message;
  if (channel === 'error') throw new Error(`Hyperliquid: ${String(data)}`);
  if (channel === 'subscriptionResponse') {
    const { method, subscription } = data as Answer;
    return method === 'subscribe' ? { subscribed: subscription.coin, trades: [] } : { trades: [] };
  }
  if (channel !== 'trades') return { trades: [] };
  const raw = data as RawTrade[];
  return { coin: raw[0]?.coin, trades: raw.map(parseTrade) };
}
