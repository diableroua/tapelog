import type { Market } from '../../api';
import { tip } from '../../components';
import { MinSizeInput } from '../../features/filters';
import { Connection, StatusMark } from '../../features/status';
import { unitNote, type Period } from '../../lib';
import styles from './TapeHead.module.css';

interface Props {
  exchange: string;
  market: Market | undefined;
  minUsd: number;
  period: Period;
  onMinUsd: (market: number, minUsd: number) => void;
  /** Goes on the exchange and ticker, which name the window. */
  nameId: string;
}

/**
 * Title of a tape window: the exchange, its ticker, unit, connection and missing data, and the smallest series shown.
 */
export function TapeHead({ exchange, market, minUsd, period, onMinUsd, nameId }: Props) {
  if (!market) return <span id={nameId}>{exchange}</span>;
  const unit = unitNote(market.scale);
  return (
    <>
      <Connection market={market.id} />
      <StatusMark market={market.id} period={period} />
      <span id={nameId} className={styles.name} {...tip(`${exchange} ${market.symbol}`)}>
        <span className={styles.exchange}>{exchange}</span>{' '}
        <span className={styles.ticker}>{market.symbol}</span>
      </span>
      {unit && <small {...tip(unit.hint)}>{unit.text}</small>}
      <MinSizeInput value={minUsd} onChange={(value) => onMinUsd(market.id, value)} />
    </>
  );
}
