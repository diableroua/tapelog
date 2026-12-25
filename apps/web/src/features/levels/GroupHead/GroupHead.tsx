import { statusOf, type LevelColumn } from '../../../api';
import { tip } from '../../../components';
import { useLive } from '../../../hooks';
import { FIELDS, type Field } from '../constants';
import { GridHead } from '../GridHead';
import { columnNote } from '../helpers';

interface Props {
  /** null for a column without levels. */
  market: number | null;
  column: LevelColumn | undefined;
  fields: Field[];
  isLast: boolean;
}

/** Head of a column's levels: field names, and in one line why its levels are missing or partial. */
export function GroupHead({ market, column, fields, isLast }: Props) {
  const isConnected = useLive((live) =>
    market === null ? undefined : statusOf(live, market)?.connected,
  );
  const note = columnNote(column, market !== null, isConnected);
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
