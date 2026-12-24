import { useState } from 'preact/hooks';
import type { Market, Venue } from '../../api';
import { Tiling, WindowMenu, type TileWindow } from '../../components';
import { createStore } from '../../hooks';
import {
	ColumnToggles,
	FilterBar,
	chosenKey,
	minUsdOf,
	stepOf,
	stepOptions,
	useFilters,
	useReaction,
	type Filters,
} from '../../features/filters';
import { tapeWindow, useLayout } from '../../features/layout';
import { chosenAfter, LevelDetail, levelMarketsOf, type LevelChoice } from '../../features/levels';
import { CoinPicker, exchangesOf, marketOf, type Coin } from '../../features/markets';
import { MarksPanel } from '../../features/marks';
import { StatusPanel } from '../../features/status';
import { LevelsBoard, type Column } from '../LevelsBoard';
import { LevelsSource, type LevelsState } from '../LevelsSource';
import { TapeHead } from '../TapeHead';
import { TapeWindow } from '../TapeWindow';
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
	/**
	 * The level under the pointer or the focus in the levels window, and the last levels answer: read by the levels
	 * window and the tapes themselves, so that hovering and new levels redraw nothing else.
	 */
	const [hovered] = useState(() => createStore<number | null>(null));
	const [levels] = useState(() => createStore<LevelsState>({ data: undefined, error: undefined }));
	const { view, period, horizonMin } = filters;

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
	const reaction = useReaction(
		shown.map(({ id }) => id),
		step,
		filters.xBps,
	);
	const { xBps } = reaction;
	const query = step === undefined ? undefined : { period, step, xBps, horizonMin };
	const opened = selected && shown.find((market) => market.id === selected.market);

	/** Markets with levels: a market without the shared step keeps its column without them. */
	const levelMarkets = levelMarketsOf(
		columns.map(({ market }) => market),
		query?.step,
	);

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
	const select = (choice: LevelChoice | null) => {
		const next = chosenAfter(selected, choice);
		setSelected(next);
		if (next && !layout.isOpen('detail')) layout.open('detail');
	};
	/** Closing the level detail also forgets the chosen level. */
	const close = (id: string) => {
		if (id === 'detail') setSelected(null);
		layout.close(id);
	};
	const setMinUsd = (market: number, minUsd: number) => updateMarket(market, { minUsd });

	const windows: Record<string, TileWindow> = {
		filters: {
			name: 'Filters',
			content: (
				<div class={styles.filters}>
					<FilterBar
						filters={filters}
						steps={steps}
						step={step}
						reaction={reaction}
						onChange={change}
						onStep={changeStep}
					>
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
					levelMarkets={levelMarkets}
					selected={opened ? selected : null}
					onSelect={select}
					onHover={hovered.set}
					levels={levels}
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
					/>
				) : (
					note(
						'Click a level to list its large series and visits. Click it again or press Escape to let it go.',
					)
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
			title: (
				<TapeHead exchange={exchange} market={market} minUsd={minUsd} period={period} onMinUsd={setMinUsd} />
			),
			content: market ? (
				<TapeWindow
					market={market}
					minUsd={minUsd}
					period={period}
					labels={filters.labels}
					step={query?.step}
					selected={opened ? selected.aligned : null}
					hovered={hovered}
					levels={levels}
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
					isDisabled={!layout.isReady}
					onToggle={(id, isOpen) => (isOpen ? layout.open(id) : close(id))}
					onReset={layout.reset}
				/>
				{layout.isFailed && <span class="error">Layout not loaded from the service, retrying</span>}
				{layout.saveError && <span class="error">Layout not saved: {layout.saveError}</span>}
			</header>
			{reaction.isReady && <LevelsSource levelMarkets={levelMarkets} query={query} levels={levels} />}
			<Tiling
				root={layout.root}
				windows={windows}
				isLocked={!layout.isReady}
				onChange={layout.change}
				onClose={close}
				empty="Every window is closed. Open one from the Windows menu."
			/>
		</>
	);
}
