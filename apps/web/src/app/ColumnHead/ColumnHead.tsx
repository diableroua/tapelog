import type { LevelColumn, Market, Venue } from '../../api';
import { ColumnOffset } from '../../features/levels';
import { ColumnPicker, type Coin } from '../../features/markets';
import styles from './ColumnHead.module.css';

interface Props {
  exchange: string;
  coin: Coin;
  markets: Market[];
  market: Market | undefined;
  /** Levels of the market, undefined while they load. */
  column: LevelColumn | undefined;
  isReference: boolean;
  /** False when the market does not offer the step of the screen. */
  hasLevels: boolean;
  onChoose: (market: Market) => void;
  onAdd: (venue: Venue, symbol: string) => Promise<Market>;
  onStop: (market: Market) => Promise<void>;
}

/** Ticker and alignment of one exchange's levels. */
export function ColumnHead({ market, column, isReference, hasLevels, ...picker }: Props) {
  return (
    <div className={styles.head}>
      <ColumnPicker market={market} {...picker} />
      {market &&
        (hasLevels ? (
          <ColumnOffset column={column} isReference={isReference} tickSize={market.tickSize} />
        ) : (
          <span className="warn">No level step in common with the first column</span>
        ))}
    </div>
  );
}
