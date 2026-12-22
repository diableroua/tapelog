import { useState } from 'preact/hooks';
import type { Market, Venue } from '../../api';
import { Tiling, WindowMenu, type TileWindow } from '../../components';
import {
	ColumnToggles,
	FilterBar,
	chosenKey,
	minUsdOf,
	stepOf,
	stepOptions,
	useFilters,
	type Filters,
} from '../../features/filters';
import { tapeWindow, useLayout } from '../../features/layout';
import { LevelDetail, levelMarketsOf, shiftOf, useLevelsView, type LevelChoice } from '../../features/levels';
import { CoinPicker, exchangesOf, marketOf, type Coin } from '../../features/markets';
import { MarksPanel } from '../../features/marks';
import { StatusPanel } from '../../features/status';
import { TapePanel } from '../../features/tape';
import { LevelsBoard, type Column } from '../LevelsBoard';
import { TapeHead } from '../TapeHead';
import styles from './Terminal.module.css';

type Props = {
	markets: Market[];
	venues: Venue[];
	onAdd: (venue: Venue, symbol: string) => Promise<Market>;
	onStop: (market: Market) => Promise<void>;
};

const note = (text: string) => <p class={`${styles.note} dim`}>{text}</p>;

/** Puts independent features together in windows. Features do not know about each other. */
export function Terminal({ markets, venues, onAdd, onStop }: Props) {
	const { filters, update, updateView, updateMarket } = useFilters(markets);
	const [selected, setSelected] = useState<LevelChoice | null>(null);
	/** The level under the pointer or the focus in the levels window, highlighted in the tapes too. */
	const [hovered, setHovered] = useState<number | null>(null);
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

	/** Markets with levels: a market without the shared step keeps its column without them. */
	const levelMarkets = levelMarketsOf(
		columns.map(({ market }) => market),
		query?.step,
	);
	const levels = useLevelsView(
		levelMarkets.filter((id) => id !== null),
		query,
	);
	const level = hovered ?? (opened ? selected.aligned : null);
	/** Tape rows at the highlighted level. None while the column's levels are missing: its shift is unknown. */
	const highlightOf = (market: Market) => {
		const column = levels.data?.columns.find((item) => item.market === market.id);
		return level === null || !column || !query ? null : { level, step: query.step, shift: shiftOf(column) };
	};

	const present = [
		'filters',
		'levels',
		...columns.map(({ exchange }) => tapeWindow(exchange)),
		'status',
		'detail',
		'marks',
	];
	const layout = useLayout(present);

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
	const select = (choice: LevelChoice) => {
		setSelected(choice);
		if (!layout.isOpen('detail')) layout.open('detail');
	};
	const setMinUsd = (market: number, minUsd: number) => updateMarket(market, { minUsd });

	const windows: Record<string, TileWindow> = {
		filters: {
			name: 'Filters',
			content: (
				<div class={styles.filters}>
					<FilterBar filters={filters} steps={steps} step={step} onChange={change} onStep={changeStep}>
						<CoinPicker venues={venues} markets={markets} coin={view} onChange={changeCoin} />
						<ColumnToggles
							exchanges={exchanges}
							hidden={view.hidden}
							onChange={(hidden) => updateView({ hidden })}
						/>
					</FilterBar>
				</div>
			),
		},
		levels: {
			name: 'Levels',
			content: (
				<LevelsBoard
					columns={columns}
					hasExchanges={exchanges.length > 0}
					markets={markets}
					coin={view}
					filters={filters}
					query={query}
					view={levels.data}
					error={levels.error}
					levelMarkets={levelMarkets}
					selected={opened ? selected : null}
					onSelect={select}
					onHover={setHovered}
					onChoose={choose}
					onAdd={onAdd}
					onStop={onStop}
				/>
			),
		},
		status: { name: 'Status', content: <StatusPanel markets={shown} period={period} /> },
		detail: {
			name: 'Level detail',
			content:
				selected && opened && query ? (
					<LevelDetail
						market={opened.id}
						exchange={opened.exchange}
						query={query}
						level={selected.level}
						labels={filters.labels}
						onClose={() => setSelected(null)}
					/>
				) : (
					note('Click a level to list its large series and visits.')
				),
		},
		marks: {
			name: 'Marks',
			content: primary ? <MarksPanel market={primary} /> : note('Record a ticker of this coin to add marks.'),
		},
	};
	for (const { exchange, market } of columns) {
		const minUsd = market ? minUsdOf(filters.markets[market.id]) : 0;
		windows[tapeWindow(exchange)] = {
			name: `Tape: ${exchange}`,
			title: <TapeHead exchange={exchange} market={market} minUsd={minUsd} onMinUsd={setMinUsd} />,
			content: market ? (
				<TapePanel
					market={market}
					minUsd={minUsd}
					period={period}
					labels={filters.labels}
					highlight={highlightOf(market)}
				/>
			) : (
				note('Not recorded')
			),
		};
	}

	return (
		<>
			<header class={styles.header}>
				<WindowMenu
					windows={present.map((id) => ({ id, name: windows[id]!.name, isOpen: layout.isOpen(id) }))}
					onToggle={(id, isOpen) => (isOpen ? layout.open(id) : layout.close(id))}
					onReset={layout.reset}
				/>
			</header>
			{!layout.isLoading && (
				<Tiling
					root={layout.root}
					windows={windows}
					onChange={layout.change}
					onClose={layout.close}
					empty="Every window is closed. Open one from the Windows menu."
				/>
			)}
		</>
	);
}
