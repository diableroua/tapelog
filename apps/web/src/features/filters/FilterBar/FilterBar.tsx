import type { ComponentChildren } from 'preact';
import { MARKETS } from '../../../api';
import { ButtonGroup, Select } from '../../../components';
import { HORIZONS_MIN, RANGES_PCT, REACTIONS_BPS } from '../constants';
import { MinSizeInput } from '../MinSizeInput';
import { PeriodPicker } from '../PeriodPicker';
import type { Filters } from '../types';
import styles from './FilterBar.module.css';

type Props = {
	filters: Filters;
	onChange: (patch: Partial<Filters>) => void;
	/** Placed after the market. */
	children?: ComponentChildren;
};

export function FilterBar({ filters, onChange, children }: Props) {
	const market = MARKETS[filters.market]!;
	return (
		<div class={styles.bar}>
			<ButtonGroup
				value={market.id}
				options={MARKETS.map(({ id }) => id)}
				format={(id) => MARKETS[id]!.symbol.replace('USDT', '')}
				onChange={(id) => onChange({ market: id, step: MARKETS[id]!.steps[2]! })}
			/>
			{children}
			<PeriodPicker value={filters.period} onChange={(period) => onChange({ period })} />
			<Select
				label="Level"
				value={filters.step}
				options={market.steps}
				format={(step) => `$${step}`}
				onChange={(step) => onChange({ step })}
			/>
			<Select
				label="Range"
				value={filters.rangePct}
				options={RANGES_PCT}
				format={(pct) => (pct ? `±${pct}%` : 'All')}
				onChange={(rangePct) => onChange({ rangePct })}
			/>
			<Select
				label="Reaction"
				value={filters.xBps}
				options={REACTIONS_BPS}
				format={(xBps) => `${xBps} bps`}
				onChange={(xBps) => onChange({ xBps })}
			/>
			<Select
				label="within"
				value={filters.horizonMin}
				options={HORIZONS_MIN}
				format={(min) => `${min} min`}
				onChange={(horizonMin) => onChange({ horizonMin })}
			/>
			<MinSizeInput value={filters.minUsd} onChange={(minUsd) => onChange({ minUsd })} />
		</div>
	);
}
