import type { Market } from '../../api';
import { MinSizeInput } from '../../features/filters';
import { Connection } from '../../features/status';

type Props = {
	exchange: string;
	market: Market | undefined;
	minUsd: number;
	onMinUsd: (market: number, minUsd: number) => void;
};

/** Title of a tape window: the exchange, its ticker and connection, and the smallest series shown. */
export function TapeHead({ exchange, market, minUsd, onMinUsd }: Props) {
	if (!market) return <span>{exchange}</span>;
	return (
		<>
			<Connection market={market.id} />
			<span>
				{exchange} {market.symbol}
			</span>
			<MinSizeInput value={minUsd} onChange={(value) => onMinUsd(market.id, value)} />
		</>
	);
}
