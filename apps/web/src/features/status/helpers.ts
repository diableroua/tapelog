import type { Interval, Status } from '../../api';
import { time } from '../../lib';

const SHOWN_GAPS = 3;

/** The gaps the service found, cut to the period. */
export const gapsIn = (gaps: Interval[], from: number, to: number): Interval[] =>
  gaps.flatMap(({ fromTs, toTs }) => {
    const gap = { fromTs: Math.max(fromTs, from), toTs: Math.min(toTs, to) };
    return gap.fromTs < gap.toTs ? [gap] : [];
  });

/** The first gaps as time spans, and how many more there are. */
export function gapsText(gaps: Interval[]): string {
  const listed = gaps
    .slice(0, SHOWN_GAPS)
    .map((gap) => `${time(gap.fromTs, false)} – ${time(gap.toTs, false)}`);
  const more = gaps.length - SHOWN_GAPS;
  return listed.join(', ') + (more > 0 ? ` and ${more} more` : '');
}

interface StatusNote {
  text: string;
  tone?: 'warn' | 'error';
}

/** What the numbers of a period are based on, after the connection. The start of the data is no warning, a gap is. */
export function statusNotes(status: Status, from: number, to: number): StatusNote[] {
  const { connected, lastTs, loadingTs, dataFromTs, error } = status;
  const gaps = gapsIn(status.gaps, from, to);
  const notes: StatusNote[] = [];
  if (connected && lastTs === null) notes.push({ text: 'Waiting for the first trade' });
  if (loadingTs !== null) notes.push({ text: `Filling a gap: ${time(loadingTs, false)}` });
  if (dataFromTs !== null && dataFromTs > from)
    notes.push({ text: `Data from ${time(dataFromTs, false)}` });
  if (gaps.length) notes.push({ text: `Missing in this period: ${gapsText(gaps)}`, tone: 'warn' });
  if (error) notes.push({ text: `${error}. Retrying`, tone: 'error' });
  return notes;
}
