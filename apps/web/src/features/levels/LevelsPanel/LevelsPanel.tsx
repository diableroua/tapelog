import { levelOf } from '@tapelog/core';
import { useCallback, useLayoutEffect, useRef } from 'preact/hooks';
import { request, statusOf, type LevelRow as Level } from '../../../api';
import { Panel } from '../../../components';
import { useLive, usePolling } from '../../../hooks';
import { inRange, toParams } from '../helpers';
import { LevelRow } from '../LevelRow';
import type { LevelQuery } from '../types';
import styles from './LevelsPanel.module.css';

const REFRESH_MS = 3000;
/** Long periods take seconds to calculate. */
const SLOW_REFRESH_MS = 15_000;

type Props = {
	query: LevelQuery;
	rangePct: number;
	selected: number | null;
	onSelect: (level: number | null) => void;
};

export function LevelsPanel({ query, rangePct, selected, onSelect }: Props) {
	const { market, period, step, xBps, horizonMin } = query;
	const key = JSON.stringify(query);
	const isSlow = period.name === '7d' || period.name === 'custom';
	const { data = [], error } = usePolling(
		() => request<Level[]>('levels', toParams(query, Date.now())),
		isSlow ? SLOW_REFRESH_MS : REFRESH_MS,
		key,
	);
	const price = useLive((live) => statusOf(live, market)?.price ?? null);
	const rows = inRange(data, step, price, rangePct);
	const hasRows = rows.length > 0;
	const maxUsd = rows.reduce((max, row) => Math.max(max, row.buyUsd + row.sellUsd), 0);
	const current = price === null ? null : levelOf(price, step);

	const scroll = useRef<HTMLDivElement>(null);
	const goToPrice = () => {
		const row = scroll.current?.querySelector<HTMLElement>('[aria-current]');
		if (row && scroll.current) scroll.current.scrollTop = row.offsetTop - scroll.current.clientHeight / 2;
	};
	useLayoutEffect(goToPrice, [key, rangePct, hasRows]);
	const toggle = useCallback((level: number) => onSelect(level === selected ? null : level), [selected]);

	const empty = data.length
		? `No trades within ±${rangePct}% of the price in this period`
		: 'No data for this period yet';
	return (
		<Panel
			title={
				<>
					Levels <button onClick={goToPrice}>Go to price</button>
				</>
			}
			scrollRef={scroll}
			empty={!hasRows && empty}
			error={error}
		>
			<table>
				<thead>
					<tr>
						<th>Price</th>
						<th class={styles.volume} title="Market buys (green) and sells (red), USD">
							Volume
						</th>
						<th title="Market buys minus market sells, USD">Delta</th>
						<th>Trades</th>
						<th title="Share of the volume traded in the second half of the period">Recent</th>
						<th title="Times price came back to the level">Visits</th>
						<th
							title={`From the entry price, which came first within ${horizonMin} min: ${xBps} bps back (held) or ${xBps} bps further (broken). Random movement gives about half.`}
						>
							Held/broken
						</th>
						<th title="Largest series that ended here: P pushed the price, A was absorbed">Largest</th>
						<th>Last visit</th>
					</tr>
				</thead>
				<tbody>
					{rows.map((row) => (
						<LevelRow
							key={row.level}
							row={row}
							step={step}
							maxUsd={maxUsd}
							isCurrent={row.level === current}
							isSelected={row.level === selected}
							onClick={toggle}
						/>
					))}
				</tbody>
			</table>
		</Panel>
	);
}
