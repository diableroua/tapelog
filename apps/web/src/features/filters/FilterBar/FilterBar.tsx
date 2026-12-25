import type { ComponentChildren } from 'preact';
import { Select, tip } from '../../../components';
import { HORIZONS_MIN, ONE_STEP_BPS, RANGES_PCT } from '../constants';
import { PeriodPicker } from '../PeriodPicker';
import type { Filters } from '../types';
import styles from './FilterBar.module.css';

interface Props {
  filters: Filters;
  /** Steps offered by all shown markets, empty while none is recorded. */
  steps: number[];
  step: number | undefined;
  /** The reaction size in use and those offered at the step. */
  reaction: { xBps: number; options: number[] };
  onChange: (patch: Partial<Filters>) => void;
  onStep: (step: number) => void;
  /** Placed before the filters. */
  children?: ComponentChildren;
}

export function FilterBar({ filters, steps, step, reaction, onChange, onStep, children }: Props) {
  return (
    <div class={styles.bar}>
      {children}
      <PeriodPicker value={filters.period} onChange={(period) => onChange({ period })} />
      {step !== undefined && (
        <Select
          label="Level"
          value={step}
          options={steps}
          format={(value) => `$${value}`}
          onChange={onStep}
        />
      )}
      <Select
        label="Range"
        value={filters.rangePct}
        options={RANGES_PCT}
        format={(pct) => (pct ? `±${pct}%` : 'All')}
        onChange={(rangePct) => onChange({ rangePct })}
      />
      <Select
        label="Reaction"
        value={reaction.xBps}
        options={reaction.options}
        format={(xBps) => (xBps === ONE_STEP_BPS ? '1 step' : `${xBps} bps`)}
        onChange={(xBps) => onChange({ xBps })}
      />
      <Select
        label="within"
        value={filters.horizonMin}
        options={HORIZONS_MIN}
        format={(min) => `${min} min`}
        onChange={(horizonMin) => onChange({ horizonMin })}
      />
      <label {...tip('Pushed and absorbed labels of the largest series')}>
        <input
          type="checkbox"
          checked={filters.labels}
          onChange={(event) => onChange({ labels: event.currentTarget.checked })}
        />
        Labels
      </label>
    </div>
  );
}
