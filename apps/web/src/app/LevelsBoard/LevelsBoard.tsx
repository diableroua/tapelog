import { useState } from 'preact/hooks';
import type { Market, Venue } from '../../api';
import { Panel } from '../../components';
import { TYPE_NAMES } from '../../lib';
import { minUsdOf, type Filters } from '../../features/filters';
import {
	LevelsGrid,
	levelMarketsOf,
	shiftOf,
	useLevelsView,
	type LevelChoice,
	type LevelQuery,
} from '../../features/levels';
import type { Coin } from '../../features/markets';
import { Ticker } from '../../features/status';
import { TapePanel } from '../../features/tape';
import { ColumnHead } from '../ColumnHead';
import styles from './Board.module.css';

/** One exchange on the screen, with the ticker of the coin it shows, if it records one. */
export type Column = { exchange: string; market: Market | undefined };

type Props = {
	columns: Column[];
	/** False when no connected exchange offers the type and none of it is recorded. */
	hasExchanges: boolean;
	markets: Market[];
	coin: Coin;
	filters: Filters;
	/** Undefined while the step is unknown: then no column has levels. */
	query: LevelQuery | undefined;
	selected: LevelChoice | null;
	onSelect: (choice: LevelChoice) => void;
	onChoose: (market: Market) => void;
	onAdd: (venue: Venue, symbol: string) => Promise<Market>;
	onStop: (market: Market) => Promise<void>;
	onMinUsd: (market: number, minUsd: number) => void;
};

/** The summary on the left, then a column per exchange: header, levels on a shared scale, tape. */
export function Board({
	columns,
	hasExchanges,
	markets,
	coin,
	filters,
	query,
	selected,
	onSelect,
	...handlers
}: Props) {
	const [hovered, setHovered] = useState<number | null>(null);
	/** Markets with levels: a market without the shared step keeps its column without them. */
	const levelMarkets = levelMarketsOf(
		columns.map(({ market }) => market),
		query?.step,
	);
	const { data: view, error } = useLevelsView(
		levelMarkets.filter((id) => id !== null),
		query,
	);
	const reference = levelMarkets.find((id) => id !== null) ?? undefined;
	const primary = columns.find(({ market }) => market)?.market;
	const level = hovered ?? selected?.aligned ?? null;
	const columnOf = (market: Market) => view?.columns.find((column) => column.market === market.id);
	/** Tape rows at the highlighted level. None while the column's levels are missing: its shift is unknown. */
	const highlightOf = (market: Market) => {
		const column = columnOf(market);
		return level === null || !column || !query ? null : { level, step: query.step, shift: shiftOf(column) };
	};
	const nothing = columns.length
		? `${coin.base} is not recorded on the exchanges shown. Start recording it in a column above.`
		: hasExchanges
			? 'Every exchange is hidden. Tick one above.'
			: `No connected exchange offers ${TYPE_NAMES[coin.type]} markets. Choose another type.`;

	return (
		<div class={styles.board} style={{ '--columns': columns.length }}>
			<div class={styles.head}>
				{primary ? <Ticker market={primary} /> : <strong>{coin.base}</strong>}
				<small>Summary: aligned exchanges added up</small>
			</div>
			{columns.map(({ exchange, market }, i) => (
				<ColumnHead
					// A new coin starts the column over: a pending start or a failure belongs to the old one.
					key={`${exchange}:${coin.type}:${coin.base}`}
					exchange={exchange}
					coin={coin}
					markets={markets}
					market={market}
					column={market && columnOf(market)}
					isReference={market !== undefined && market.id === reference}
					hasLevels={levelMarkets[i] !== null}
					period={filters.period}
					minUsd={market ? minUsdOf(filters.markets[market.id]) : 0}
					{...handlers}
				/>
			))}
			{reference === undefined || !query ? (
				<p class={styles.nothing}>{nothing}</p>
			) : (
				<LevelsGrid
					view={view}
					error={error}
					columns={levelMarkets}
					exchanges={columns.map(({ exchange }) => exchange)}
					reference={reference}
					step={query.step}
					rangePct={filters.rangePct}
					period={filters.period}
					labels={filters.labels}
					selected={selected?.aligned ?? null}
					onHover={setHovered}
					onSelect={onSelect}
				/>
			)}
			<div />
			{columns.map(({ exchange, market }) =>
				market ? (
					<TapePanel
						key={exchange}
						market={market}
						minUsd={minUsdOf(filters.markets[market.id])}
						period={filters.period}
						labels={filters.labels}
						highlight={highlightOf(market)}
					/>
				) : (
					<Panel key={exchange} title="Tape" empty="Not recorded">
						{null}
					</Panel>
				),
			)}
		</div>
	);
}
