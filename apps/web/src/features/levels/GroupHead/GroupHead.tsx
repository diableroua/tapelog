import { statusOf, type LevelColumn } from '../../../api';
import { tip } from '../../../components';
import { useLive } from '../../../hooks';
import { bounds, type Period } from '../../../lib';
import { FIELDS, type Field } from '../constants';
import { GridHead } from '../GridHead';
import { columnNote } from '../helpers';

interface Props {
  /** null for a column without levels. */
  market: number | null;
  column: LevelColumn | undefined;
  /** What the levels are counted over. */
  period: Period;
  fields: Field[];
  isLast: boolean;
}

/** Head of a column's levels: field names, and in one line why its levels are missing or partial. */
export function GroupHead({ market, column, period, fields, isLast }: Props) {
  const isConnected = useLive((live) =>
    market === null ? undefined : statusOf(live, market)?.connected,
  );
  const { from } = bounds(period, Date.now());
  const note = columnNote(column, market !== null, isConnected, from);
  return (
    <GridHead
      kind="group"
      isLast={isLast}
      notes={[note !== null && { text: note, tone: 'warn', title: note }]}
    >
      {fields.map((field) => (
        <span key={field} {...tip(FIELDS[field].title || undefined)}>
          {FIELDS[field].name}
        </span>
      ))}
    </GridHead>
  );
}
