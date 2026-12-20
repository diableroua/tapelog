import { useState } from 'preact/hooks';
import { MARKETS } from '../api';
import { FilterBar, useFilters, type Filters } from '../features/filters';
import { LevelDetail, LevelsPanel } from '../features/levels';
import { MarksPanel } from '../features/marks';
import { StatusLine, Ticker } from '../features/status';
import { TapePanel } from '../features/tape';
import styles from './App.module.css';

/** Puts independent features together. Features do not know about each other. */
export function App() {
	const [filters, updateFilters] = useFilters();
	const [level, setLevel] = useState<number | null>(null);
	const { period, step, xBps, horizonMin, rangePct, minUsd } = filters;
	const market = MARKETS[filters.market]!;
	const levelQuery = { market: market.id, period, step, xBps, horizonMin };

	const change = (patch: Partial<Filters>) => {
		if ('step' in patch || 'market' in patch) setLevel(null);
		updateFilters(patch);
	};

	return (
		<>
			<header class={styles.header}>
				<FilterBar filters={filters} onChange={change}>
					<Ticker market={market} />
				</FilterBar>
			</header>
			<StatusLine market={market.id} period={period} />
			<main class={styles.main}>
				<LevelsPanel query={levelQuery} rangePct={rangePct} selected={level} onSelect={setLevel} />
				<TapePanel market={market.id} minUsd={minUsd} period={period} />
				<aside class={styles.aside}>
					{level !== null && <LevelDetail query={levelQuery} level={level} onClose={() => setLevel(null)} />}
					<MarksPanel market={market.id} />
				</aside>
			</main>
		</>
	);
}
