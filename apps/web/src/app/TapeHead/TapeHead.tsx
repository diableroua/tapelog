import type { Market } from '../../api';
import { MinSizeInput } from '../../features/filters';
import { Connection, StatusMark } from '../../features/status';
import type { Period } from '../../lib';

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
 * Title of a tape window: the exchange, its ticker, connection and missing data, and the smallest series shown.
 */
export function TapeHead({ exchange, market, minUsd, period, onMinUsd, nameId }: Props) {
  if (!market) return <span id={nameId}>{exchange}</span>;
  return (
    <>
      <Connection market={market.id} />
      <StatusMark market={market.id} period={period} />
      <span id={nameId}>
        {exchange} {market.symbol}
      </span>
      <MinSizeInput value={minUsd} onChange={(value) => onMinUsd(market.id, value)} />
    </>
  );
}
