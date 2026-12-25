import type { SummaryRow } from '../../../api';
import { tip } from '../../../components';
import { exactPrice } from '../../../lib';
import { VolumeBar } from '../VolumeBar';
import styles from './SummaryCell.module.css';

interface Props {
  price: number;
  step: number;
  summary: SummaryRow | undefined;
  maxUsd: number;
  /** Exchange of each market that can confirm: aligned and without gaps of over 5 min in total in the period. */
  names: Map<number, string>;
  /** Some aligned market is incomplete: the volume is a partial sum. */
  isPartial: boolean;
  /** The last price is within the level. */
  isCurrent: boolean;
}

/** Reference price, volume of all aligned markets and how many of the complete ones confirm the level. */
export function SummaryCell({ price, step, summary, maxUsd, names, isPartial, isCurrent }: Props) {
  const confirmed = summary?.confirmedBy.flatMap((market) => names.get(market) ?? []) ?? [];
  const hint = confirmed.length
    ? `Confirmed by ${confirmed.join(', ')}`
    : 'No complete exchange has a large volume here';
  return (
    <>
      <b
        className={isCurrent ? styles.current : ''}
        {...tip(isCurrent ? 'The price is at this level now' : undefined)}
      >
        {exactPrice(price, step)}
      </b>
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
      <span className={confirmed.length ? '' : 'dim'} {...tip(hint)}>
        {summary ? `${confirmed.length}/${names.size}` : ''}
      </span>
    </>
  );
}
