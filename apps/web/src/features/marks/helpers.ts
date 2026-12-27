import type { MarksView } from '../../api';
import { bps } from '../../lib';

/** A share from 0 to 1 as a whole percent, an unknown one as any unknown value. */
export const share = (value: number | null) =>
  value === null ? bps(null) : `${Math.round(value * 100)}%`;

/** Whether this ticker has no marks and no ticker has a result to show. */
export const hasNothing = ({ marks, all }: Pick<MarksView, 'marks' | 'all'>) =>
  !marks.length && all.every(({ count }) => count === 0);
