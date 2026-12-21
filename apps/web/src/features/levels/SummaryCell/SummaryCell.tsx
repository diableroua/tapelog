import type { SummaryRow } from '../../../api';
import { exactPrice } from '../../../lib';
import { VolumeBar } from '../VolumeBar';

type Props = {
	price: number;
	step: number;
	summary: SummaryRow | undefined;
	maxUsd: number;
	/** Exchange of each aligned market: those that can confirm. */
	names: Map<number, string>;
};

/** Reference price, volume of all aligned markets and how many of them confirm the level. */
export function SummaryCell({ price, step, summary, maxUsd, names }: Props) {
	const confirmed = summary?.confirmedBy.map((market) => names.get(market)) ?? [];
	const hint = confirmed.length ? `Confirmed by ${confirmed.join(', ')}` : 'No exchange has a large volume here';
	return (
		<>
			<b>{exactPrice(price, step)}</b>
			<span>
				{summary ? <VolumeBar buyUsd={summary.buyUsd} sellUsd={summary.sellUsd} maxUsd={maxUsd} /> : '–'}
			</span>
			<span class={confirmed.length ? '' : 'dim'} title={hint}>
				{summary ? `${confirmed.length}/${names.size}` : ''}
			</span>
		</>
	);
}
