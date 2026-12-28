import { useQueries, useQuery } from '@tanstack/react-query';
import { MARKET_TYPES, type Market, type MarketType, type Venue } from '../../../api';
import { ButtonGroup, SearchSelect, WarningMark } from '../../../components';
import { TYPE_NAMES } from '../../../lib';
import {
  checkTexts,
  findCoins,
  findRecordedCoins,
  isChosenByTurnover,
  noCoinText,
  unionOfBases,
  type Coin,
} from '../helpers';
import { coinsQuery, tickersQuery } from '../queries';
import styles from './CoinPicker.module.css';

interface Props {
  venues: Venue[];
  markets: Market[];
  coin: Coin;
  onChange: (coin: Coin) => void;
}

/**
 * Type of market, then a coin: for USD-M a recorded one, else one listed or recorded on any exchange of the type.
 * Nothing starts recording here.
 */
export function CoinPicker({ venues, markets, coin, onChange }: Props) {
  const isByTurnover = isChosenByTurnover(coin.type);
  const { data: chosen } = useQuery(coinsQuery);
  const failedCheck = isByTurnover && chosen ? checkTexts(chosen) : null;
  // What is recorded by turnover needs no lists of the exchanges.
  const ofType = isByTurnover ? [] : venues.filter((venue) => venue.type === coin.type);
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
  let empty = lists ? 'No such coin' : 'Loading…';
  if (isByTurnover) empty = noCoinText(markets, chosen?.coins);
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
        search={(text) =>
          isByTurnover
            ? findRecordedCoins(markets, chosen?.coins ?? [], text)
            : findCoins(unionOfBases(lists ?? [], recorded), text)
        }
        empty={empty}
        onChoose={(base) => onChange({ ...coin, base })}
        mark={failedCheck && <WarningMark tone="error" text={failedCheck} />}
      />
    </div>
  );
}
