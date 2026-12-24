export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** Start of the UTC day. */
export const dayStart = (ts: number) => Math.floor(ts / DAY) * DAY;

/** UTC day as YYYY-MM-DD. */
export const isoDay = (ts: number) => new Date(ts).toISOString().slice(0, 10);

/** UTC time with milliseconds, for messages. */
export const isoTime = (ts: number) => new Date(ts).toISOString();
