import { request, type SeriesRow, type VisitRow } from '../../../api';
import { Panel } from '../../../components';
import { usePolling } from '../../../hooks';
import { exactPrice, time, tone, usd } from '../../../lib';
import { toParams } from '../helpers';
import type { LevelQuery } from '../types';
import styles from './LevelDetail.module.css';

const REFRESH_MS = 15_000;
const RESULTS = { held: 'held', broken: 'broken', none: 'no reaction', unknown: 'unknown' };

type Props = { query: LevelQuery; level: number; onClose: () => void };

/** Every visit and the largest series of one level. */
export function LevelDetail({ query, level, onClose }: Props) {
	const { step } = query;
	const { data, error } = usePolling(
		() => request<{ visits: VisitRow[]; series: SeriesRow[] }>('level', { level, ...toParams(query, Date.now()) }),
		REFRESH_MS,
		`${level}:${JSON.stringify(query)}`,
	);
	const title = `${exactPrice(level * step, step)}–${exactPrice((level + 1) * step, step)}`;
	return (
		<Panel
			title={
				<>
					{title} <button onClick={onClose}>Close</button>
				</>
			}
			empty={!data && !error && 'Loading…'}
			error={error}
		>
			<div class={styles.columns}>
				<table>
					<thead>
						<tr>
							<th>Visit</th>
							<th>From</th>
							<th>Result</th>
						</tr>
					</thead>
					<tbody>
						{data?.visits.map((visit) => (
							<tr key={visit.ts}>
								<td>{time(visit.ts)}</td>
								<td>{visit.approach === 1 ? 'below' : 'above'}</td>
								<td>{visit.result ? RESULTS[visit.result] : 'open'}</td>
							</tr>
						))}
					</tbody>
				</table>
				<table>
					<thead>
						<tr>
							<th>Largest series</th>
							<th>USD</th>
							<th>Label</th>
						</tr>
					</thead>
					<tbody>
						{data?.series.map((series) => (
							<tr key={`${series.knownTs}:${series.side}`}>
								<td>{time(series.knownTs)}</td>
								<td class={tone(series.side)}>{usd(series.usd)}</td>
								<td>{series.label}</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</Panel>
	);
}
