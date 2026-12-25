import { ButtonGroup, DraftInput } from '../../../components';
import { PERIODS, bounds, type Period } from '../../../lib';
import { toLocalInput } from '../helpers';
import styles from './PeriodPicker.module.css';

const NAMES = [...(Object.keys(PERIODS) as (keyof typeof PERIODS)[]), 'custom'] as const;
const EDGES = ['from', 'to'] as const;

interface Props {
  value: Period;
  onChange: (period: Period) => void;
}

export function PeriodPicker({ value, onChange }: Props) {
  const choose = (name: Period['name']) =>
    onChange(name === 'custom' ? { name, ...bounds(value, Date.now()) } : { name });
  return (
    <div className={styles.picker}>
      <ButtonGroup value={value.name} options={NAMES} onChange={choose} />
      {value.name === 'custom' &&
        EDGES.map((edge) => (
          <DraftInput
            key={edge}
            type="datetime-local"
            aria-label={edge}
            value={toLocalInput(value[edge])}
            onCommit={(text) => {
              const ts = new Date(text).getTime();
              if (Number.isFinite(ts)) onChange({ ...value, [edge]: ts });
            }}
          />
        ))}
    </div>
  );
}
