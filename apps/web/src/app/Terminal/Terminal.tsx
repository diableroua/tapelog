import { useState } from 'preact/hooks';
import type { Market, Venue } from '../../api';
import {
	ColumnToggles,
	FilterBar,
	chosenKey,
	stepOf,
	stepOptions,
	useFilters,
	type Filters,
} from '../../features/filters';
import { LevelDetail, type LevelChoice } from '../../features/levels';
import { CoinPicker, exchangesOf, marketOf, type Coin } from '../../features/markets';
import { MarksPanel } from '../../features/marks';
import { Board, type Column } from '../Board';
import styles from './Terminal.module.css';

/** From this many columns, narrow screens move the side panel under the board to give the tapes room. */
const MANY_COLUMNS = 3;

type Props = {
	markets: Market[];
	venues: Venue[];
	onAdd: (venue: Venue, symbol: string) => Promise<Market>;
	onStop: (market: Market) => Promise<void>;
};

/** Puts independent features together. Features do not know about each other. */
export function Terminal({ markets, venues, onAdd, onStop }: Props) {
	const { filters, update, updateView, updateMarket } = useFilters(markets);
	const [selected, setSelected] = useState<LevelChoice | null>(null);
	const { view, period, xBps, horizonMin } = filters;

	const exchanges = exchangesOf(venues, markets, view.type);
	const columns: Column[] = exchanges
		.filter((exchange) => !view.hidden.includes(exchange))
		.map((exchange) => ({
			exchange,
			market: marketOf(markets, exchange, view, view.chosen[chosenKey({ exchange, ...view })]),
		}));
	const shown = columns.flatMap(({ market }) => (market ? [market] : []));
	/** Marks, the remembered step and the reference of the alignment belong to the first market shown. */
	const primary = shown[0];
	const steps = stepOptions(shown);
	const step = primary && stepOf(steps, filters.markets[primary.id]);
	const query = step === undefined ? undefined : { period, step, xBps, horizonMin };
	const opened = selected && shown.find((market) => market.id === selected.market);

	const change = (patch: Partial<Filters>) => {
		if ('period' in patch) setSelected(null);
		update(patch);
	};
	const changeCoin = (coin: Coin) => {
		setSelected(null);
		updateView(coin);
	};
	const changeStep = (next: number) => {
		setSelected(null);
		if (primary) updateMarket(primary.id, { step: next });
	};
	// Built on the latest view: two quick choices in different columns both stay.
	const choose = (market: Market) =>
		updateView((latest) => ({ chosen: { ...latest.chosen, [chosenKey(market)]: market.id } }));

	return (
		<>
			<header class={styles.header}>
				<FilterBar filters={filters} steps={steps} step={step} onChange={change} onStep={changeStep}>
					<CoinPicker venues={venues} markets={markets} coin={view} onChange={changeCoin} />
					<ColumnToggles
						exchanges={exchanges}
						hidden={view.hidden}
						onChange={(hidden) => updateView({ hidden })}
					/>
				</FilterBar>
			</header>
			<main class={`${styles.main} ${columns.length >= MANY_COLUMNS ? styles.many : ''}`}>
				<Board
					columns={columns}
					hasExchanges={exchanges.length > 0}
					markets={markets}
					coin={view}
					filters={filters}
					query={query}
					selected={opened ? selected : null}
					onSelect={setSelected}
					onChoose={choose}
					onAdd={onAdd}
					onStop={onStop}
					onMinUsd={(market, minUsd) => updateMarket(market, { minUsd })}
				/>
				<aside class={styles.aside}>
					{selected && opened && query && (
						<LevelDetail
							market={opened.id}
							exchange={opened.exchange}
							query={query}
							level={selected.level}
							labels={filters.labels}
							onClose={() => setSelected(null)}
						/>
					)}
					{primary && <MarksPanel market={primary} />}
				</aside>
			</main>
		</>
	);
}
