import { useQuery } from '@tanstack/react-query';
import type { Market } from '../../../api';
import { SearchSelect, tip } from '../../../components';
import {
  defaultTicker,
  findTickers,
  isChosenByTurnover,
  recordedOf,
  stopTexts,
  unitNote,
  type Coin,
} from '../helpers';
import { tickersQuery } from '../queries';
import { useAddMarket, useStopMarket } from '../useMarkets';
import styles from './ColumnPicker.module.css';

interface Props {
  exchange: string;
  coin: Coin;
  markets: Market[];
  /** The ticker the column shows, undefined when the exchange does not record the coin. */
  market: Market | undefined;
  onChoose: (market: Market) => void;
}

/**
 * Ticker of the coin on one exchange. USD-M offers the recorded ones only; of the other types a recording starts and
 * stops when the user asks for it.
 */
export function ColumnPicker({ exchange, coin, markets, market, onChoose }: Props) {
  const adding = useAddMarket(onChoose);
  const stopping = useStopMarket();
  const isBusy = adding.isPending || stopping.isPending;
  const failure = adding.error ?? stopping.error;
  const venue = { exchange, type: coin.type };
  const { data: tickers, failureReason } = useQuery(tickersQuery(venue));
  const recorded = recordedOf(markets, exchange, coin);
  const isByTurnover = isChosenByTurnover(coin.type);
  // By symbol for USD-M: the list of an exchange names a converted coin by its own unit.
  const ofCoin =
    tickers?.filter((ticker) =>
      isByTurnover
        ? recorded.some(({ symbol }) => symbol === ticker.symbol)
        : ticker.base === coin.base,
    ) ?? [];
  const offer = market || isByTurnover ? undefined : defaultTicker(ofCoin, coin.base);
  const unit = market && unitNote(market.scale);

  /** A failure is shown until the next action. */
  const forgetFailure = () => {
    adding.reset();
    stopping.reset();
  };
  const choose = (symbol: string) => {
    forgetFailure();
    const known = recorded.find((item) => item.symbol === symbol);
    if (known) onChoose(known);
    else if (!isByTurnover) adding.mutate({ venue, symbol });
  };
  const stop = (stopped: Market) => {
    if (!window.confirm(stopTexts(stopped.symbol, exchange).question)) return;
    forgetFailure();
    stopping.mutate(stopped);
  };
  const isListed = ofCoin.length > 0 || recorded.length > 0;
  let absence = 'Loading…';
  if (!coin.base) absence = 'No coin chosen';
  else if (isByTurnover) absence = 'Not recorded';
  else if (tickers) absence = 'Not listed';
  else if (failureReason) absence = 'Cannot load tickers';

  return (
    <div className={styles.picker}>
      <strong>{exchange}</strong>
      {isListed && (
        <SearchSelect
          label={`${exchange} ticker`}
          value={market?.symbol ?? ''}
          placeholder={isBusy ? 'Starting…' : 'Other ticker'}
          search={(text) =>
            findTickers(
              ofCoin,
              recorded.map((item) => item.symbol),
              text,
            )
          }
          empty="No such ticker"
          onChoose={choose}
        />
      )}
      {unit && <small {...tip(unit.hint)}>{unit.text}</small>}
      {!isByTurnover && market && markets.length > 1 && (
        <button
          type="button"
          disabled={isBusy}
          aria-label={`Stop recording ${market.symbol}`}
          {...tip(stopTexts(market.symbol, exchange).hint)}
          onClick={() => stop(market)}
        >
          ×
        </button>
      )}
      {offer && (
        <button type="button" disabled={isBusy} onClick={() => choose(offer.symbol)}>
          Record {offer.symbol}
        </button>
      )}
      {!isListed && <span className="dim">{absence}</span>}
      {failure && <span className="error">{String(failure)}</span>}
    </div>
  );
}
