const sign = (value: number) => (value < 0 ? '−' : '+');
const twoDigits = (value: number) => String(value).padStart(2, '0');

/** Compact dollars: 950, 43K, 1.2M, 2.50B. */
export function usd(value: number): string {
  if (value >= 999.5e6) return `${(value / 1e9).toFixed(2)}B`;
  if (value >= 99.95e6) return `${(value / 1e6).toFixed(0)}M`;
  if (value >= 999.5e3) return `${(value / 1e6).toFixed(1)}M`;
  if (value >= 1e3) return `${(value / 1e3).toFixed(0)}K`;
  return value.toFixed(0);
}

export const signedUsd = (value: number) => sign(value) + usd(Math.abs(value));

/** Signed bps. Values that round to zero carry no sign, unknown ones are a dot. */
export function bps(value: number | null, digits = 1): string {
  if (value === null) return '·';
  const text = Math.abs(value).toFixed(digits);
  return Number(text) === 0 ? text : sign(value) + text;
}

/** Digits after the point in multiples of a step like 10, 0.5 or 0.00002. */
const digitsOf = (step: number) => Math.max(0, -Math.floor(Math.log10(step) + 1e-9));

/** Price as a multiple of a level step or of the tick size. */
export const exactPrice = (value: number, step: number) => value.toFixed(digitsOf(step));

/** Signed difference of two prices. */
export const signedPrice = (value: number, step: number) =>
  sign(value) + exactPrice(Math.abs(value), step);

/** Price bounds of a level. */
export const levelTitle = (level: number, step: number) =>
  `${exactPrice(level * step, step)}–${exactPrice((level + 1) * step, step)}`;

const clockOf = (date: Date, withSeconds: boolean) =>
  [date.getHours(), date.getMinutes(), ...(withSeconds ? [date.getSeconds()] : [])]
    .map(twoDigits)
    .join(':');

const dayOf = (date: Date) => `${twoDigits(date.getDate())}.${twoDigits(date.getMonth() + 1)}`;

/** Local time, with the date when it is not today. */
export function time(ts: number, withSeconds = true): string {
  const date = new Date(ts);
  const clock = clockOf(date, withSeconds);
  const isToday = date.toDateString() === new Date().toDateString();
  return isToday ? clock : `${dayOf(date)} ${clock}`;
}

/** Local date and time to the minute, for a text that can stay on the screen past midnight. */
export const dayTime = (ts: number) => `${dayOf(new Date(ts))} ${clockOf(new Date(ts), false)}`;

/** Global class for the colour of a signed value. */
export function tone(value: number | null) {
  if (value === null || value === 0) return '';
  return value > 0 ? 'up' : 'down';
}
