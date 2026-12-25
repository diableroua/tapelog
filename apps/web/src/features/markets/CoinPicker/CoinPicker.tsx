import { MARKET_TYPES, type Market, type MarketType, type Venue } from '../../../api';
import { ButtonGroup, SearchSelect } from '../../../components';
import { usePolling } from '../../../hooks';
import { TYPE_NAMES } from '../../../lib';
import { findCoins, unionOfBases, type Coin } from '../helpers';
import { TICKERS_REFRESH_MS, loadTickers } from '../tickers';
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
  const { data: lists } = usePolling(
    // A venue that does not answer leaves its coins out, but not those of the others.
    () => Promise.all(ofType.map((venue) => loadTickers(venue).catch(() => undefined))),
    TICKERS_REFRESH_MS,
    coin.type,
  );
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
