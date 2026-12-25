import { useQueries } from '@tanstack/react-query';
import { MARKET_TYPES, type Market, type MarketType, type Venue } from '../../../api';
import { ButtonGroup, SearchSelect } from '../../../components';
import { TYPE_NAMES } from '../../../lib';
import { findCoins, unionOfBases, type Coin } from '../helpers';
import { tickersQuery } from '../queries';
import styles from './CoinPicker.module.css';

interface Props {
  venues: Venue[];
  markets: Market[];
  coin: Coin;
  onChange: (coin: Coin) => void;
}

/** Type of market, then a coin listed or recorded on any exchange of that type. Nothing starts recording here. */
export function CoinPicker({ venues, markets, coin, onChange }: Props) {
  const ofType = venues.filter((venue) => venue.type === coin.type);
  // A venue that does not answer leaves its coins out, but not those of the others.
  const lists = useQueries({
    queries: ofType.map(tickersQuery),
    combine: (venueLists) =>
      venueLists.every(({ data, failureReason }) => data || failureReason)
        ? venueLists.map(({ data }) => data)
        : undefined,
  });
  const recorded = markets
    .filter((market) => market.type === coin.type)
    .map((market) => market.base);
  return (
    <div className={styles.picker}>
      <ButtonGroup
        value={coin.type}
        options={MARKET_TYPES}
        format={(id) => TYPE_NAMES[id]}
        onChange={(type: MarketType) => onChange({ ...coin, type })}
      />
      <SearchSelect
        label="Coin"
        value={coin.base}
        placeholder="Choose a coin"
        search={(text) => findCoins(unionOfBases(lists ?? [], recorded), text)}
        empty={lists ? 'No such coin' : 'Loading…'}
        onChoose={(base) => onChange({ ...coin, base })}
      />
    </div>
  );
}
