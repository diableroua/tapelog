import type { SummaryRow } from '../../../api';
import { exactPrice } from '../../../lib';
import { VolumeBar } from '../VolumeBar';

type Props = {
	price: number;
	step: number;
	summary: SummaryRow | undefined;
	maxUsd: number;
	/** Exchange of each market that can confirm: aligned and without gaps of over 5 min in total in the period. */
	names: Map<number, string>;
	/** Some aligned market is incomplete: the volume is a partial sum. */
	isPartial: boolean;
};

/** Reference price, volume of all aligned markets and how many of the complete ones confirm the level. */
export function SummaryCell({ price, step, summary, maxUsd, names, isPartial }: Props) {
	const confirmed = summary?.confirmedBy.flatMap((market) => names.get(market) ?? []) ?? [];
	const hint = confirmed.length
		? `Confirmed by ${confirmed.join(', ')}`
		: 'No complete exchange has a large volume here';
	return (
		<>
			<b>{exactPrice(price, step)}</b>
			<span>
				{summary ? (
					<VolumeBar
						buyUsd={summary.buyUsd}
						sellUsd={summary.sellUsd}
						maxUsd={maxUsd}
						isPartial={isPartial}
					/>
				) : (
					'–'
				)}
			</span>
			<span class={confirmed.length ? '' : 'dim'} title={hint}>
				{summary ? `${confirmed.length}/${names.size}` : ''}
			</span>
		</>
	);
}
