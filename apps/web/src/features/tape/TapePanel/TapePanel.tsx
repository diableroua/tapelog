import type { Market } from '../../../api';
import type { Period } from '../../../lib';
import { TapeTable } from '../TapeTable';
import { useTape } from '../useTape';

type Props = {
	market: Market;
	minUsd: number;
	period: Period;
	labels: boolean;
	/** Level of the reference scale to highlight, with the step and the market's shift to that scale. */
	highlight: { level: number; step: number; shift: number } | null;
};

/** Loads the tape. New filters start a new table, so a pause never outlives its rows. */
export function TapePanel({ market: { id, tickSize }, minUsd, period, labels, highlight }: Props) {
	const { rows, error } = useTape(id, minUsd, period);
	return (
		<TapeTable
			key={JSON.stringify([id, minUsd, period])}
			rows={rows}
			error={error}
			tickSize={tickSize}
			labels={labels}
			highlight={highlight}
		/>
	);
}
