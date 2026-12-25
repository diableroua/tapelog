import type { LevelColumn } from '../../../api';
import { tip } from '../../../components';
import { offsetText } from '../helpers';

const HINT =
  'Median of this price minus the reference price over the period. Not aligned: no common seconds, or more than 2% apart. Then the column is placed at its own prices and left out of the summary.';

interface Props {
  column: LevelColumn | undefined;
  isReference: boolean;
  tickSize: number;
}

/** How far a column's prices are from the reference. */
export function ColumnOffset({ column, isReference, tickSize }: Props) {
  const text = offsetText(column, isReference, tickSize);
  return (
    <span className={column?.shift === null ? 'warn' : 'dim'} {...tip(HINT)}>
      {text}
    </span>
  );
}
