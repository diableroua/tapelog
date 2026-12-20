import { useState } from 'preact/hooks';
import type { Market, MarketType } from '../../api';
import { FilterBar, useFilters, type Filters } from '../../features/filters';
import { LevelDetail, LevelsPanel } from '../../features/levels';
import { MarketPicker } from '../../features/markets';
import { MarksPanel } from '../../features/marks';
import { StatusLine, Ticker } from '../../features/status';
import { TapePanel } from '../../features/tape';
import styles from './Terminal.module.css';

type Props = {
	markets: Market[];
	onAdd: (type: MarketType, symbol: string) => Promise<Market>;
	onStop: (market: Market) => Promise<Market[]>;
};

/** Puts independent features together. Features do not know about each other. */
export function Terminal({ markets, onAdd, onStop }: Props) {
	const { filters, update, selectMarket } = useFilters(markets);
	const [level, setLevel] = useState<number | null>(null);
	const { period, step, xBps, horizonMin, rangePct, minUsd } = filters;
	const market = markets.find(({ id }) => id === filters.market) ?? markets[0]!;
	const levelQuery = { market: market.id, period, step, xBps, horizonMin };

	const change = (patch: Partial<Filters>) => {
		if ('step' in patch) setLevel(null);
		update(patch);
	};
	const select = (next: Market) => {
		setLevel(null);
		selectMarket(next);
	};

	return (
		<>
			<header class={styles.header}>
				<FilterBar market={market} filters={filters} onChange={change}>
					<MarketPicker markets={markets} selected={market} onSelect={select} onAdd={onAdd} onStop={onStop} />
					<Ticker market={market} />
				</FilterBar>
			</header>
			<StatusLine market={market.id} period={period} />
			<main class={styles.main}>
				<LevelsPanel query={levelQuery} rangePct={rangePct} selected={level} onSelect={setLevel} />
				<TapePanel market={market} minUsd={minUsd} period={period} />
				<aside class={styles.aside}>
					{level !== null && <LevelDetail query={levelQuery} level={level} onClose={() => setLevel(null)} />}
					<MarksPanel market={market} />
				</aside>
			</main>
		</>
	);
}
