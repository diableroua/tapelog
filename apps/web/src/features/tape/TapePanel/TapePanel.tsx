import type { Period } from '../../../lib';
import { TapeTable } from '../TapeTable';
import { useTape } from '../useTape';

type Props = { market: number; minUsd: number; period: Period };

/** Loads the tape. New filters start a new table, so a pause never outlives its rows. */
export function TapePanel({ market, minUsd, period }: Props) {
	const { rows, error } = useTape(market, minUsd, period);
	return <TapeTable key={JSON.stringify([market, minUsd, period])} rows={rows} error={error} />;
}
