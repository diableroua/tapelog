import type { LevelColumn, Market, Venue } from '../../api';
import { MinSizeInput } from '../../features/filters';
import { ColumnOffset } from '../../features/levels';
import { ColumnPicker, type Coin } from '../../features/markets';
import { StatusLine } from '../../features/status';
import type { Period } from '../../lib';
import styles from './ColumnHead.module.css';

type Props = {
	exchange: string;
	coin: Coin;
	markets: Market[];
	market: Market | undefined;
	/** Levels of the market, undefined while they load. */
	column: LevelColumn | undefined;
	isReference: boolean;
	/** False when the market does not offer the step of the screen. */
	hasLevels: boolean;
	period: Period;
	minUsd: number;
	onChoose: (market: Market) => void;
	onAdd: (venue: Venue, symbol: string) => Promise<Market>;
	onStop: (market: Market) => Promise<void>;
	onMinUsd: (market: number, minUsd: number) => void;
};

/** Ticker, alignment, tape size and state of one exchange. */
export function ColumnHead({ market, column, isReference, hasLevels, period, minUsd, onMinUsd, ...picker }: Props) {
	return (
		<div class={styles.head}>
			<ColumnPicker market={market} {...picker} />
			{market && (
				<div class={styles.line}>
					{hasLevels ? (
						<ColumnOffset column={column} isReference={isReference} tickSize={market.tickSize} />
					) : (
						<span class="warn">No level step in common with the first column</span>
					)}
					<MinSizeInput value={minUsd} onChange={(value) => onMinUsd(market.id, value)} />
				</div>
			)}
			{market && <StatusLine market={market.id} period={period} />}
		</div>
	);
}
