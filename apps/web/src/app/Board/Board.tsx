import { useState } from 'preact/hooks';
import type { Market, Venue } from '../../api';
import { Panel } from '../../components';
import { minUsdOf, type Filters } from '../../features/filters';
import { LevelsGrid, shiftOf, useLevelsView, type LevelChoice, type LevelQuery } from '../../features/levels';
import type { Coin } from '../../features/markets';
import { Ticker } from '../../features/status';
import { TapePanel } from '../../features/tape';
import { ColumnHead } from '../ColumnHead';
import styles from './Board.module.css';

/** One exchange on the screen, with the ticker of the coin it shows, if it records one. */
export type Column = { exchange: string; market: Market | undefined };

type Props = {
	columns: Column[];
	markets: Market[];
	coin: Coin;
	filters: Filters;
	query: LevelQuery;
	selected: LevelChoice | null;
	onSelect: (choice: LevelChoice) => void;
	onChoose: (market: Market) => void;
	onAdd: (venue: Venue, symbol: string) => Promise<Market>;
	onStop: (market: Market) => Promise<void>;
	onMinUsd: (market: number, minUsd: number) => void;
};

/** The summary on the left, then a column per exchange: header, levels on a shared scale, tape. */
export function Board({ columns, markets, coin, filters, query, selected, onSelect, ...handlers }: Props) {
	const [hovered, setHovered] = useState<number | null>(null);
	/** Markets with levels: a market without the shared step keeps its column without them. */
	const levelMarkets = columns.map(({ market }) => (market?.steps.includes(query.step) ? market.id : null));
	const { data: view, error } = useLevelsView(
		levelMarkets.filter((id) => id !== null),
		query,
	);
	const reference = levelMarkets.find((id) => id !== null) ?? undefined;
	const primary = columns.find(({ market }) => market)?.market;
	const level = hovered ?? selected?.aligned ?? null;
	const columnOf = (market: Market) => view?.columns.find((column) => column.market === market.id);

	return (
		<div class={styles.board} style={{ '--columns': columns.length }}>
			<div class={styles.head}>
				{primary ? <Ticker market={primary} /> : <strong>{coin.base}</strong>}
				<small>Summary: aligned exchanges added up</small>
			</div>
			{columns.map(({ exchange, market }, i) => (
				<ColumnHead
					key={exchange}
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
			{reference === undefined ? (
				<p class={styles.nothing}>
					{columns.length
						? `${coin.base} is not recorded on the exchanges shown. Start recording it in a column above.`
						: 'Every exchange is hidden. Tick one above.'}
				</p>
			) : (
				<LevelsGrid
					view={view}
					error={error}
					columns={levelMarkets}
					exchanges={columns.map(({ exchange }) => exchange)}
					reference={reference}
					step={query.step}
					rangePct={filters.rangePct}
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
						highlight={
							level === null ? null : { level, step: query.step, shift: shiftOf(columnOf(market)) }
						}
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
