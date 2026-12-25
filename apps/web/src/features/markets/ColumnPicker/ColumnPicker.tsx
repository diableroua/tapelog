import { useQuery } from '@tanstack/react-query';
import type { Market } from '../../../api';
import { SearchSelect, tip } from '../../../components';
import { defaultTicker, findTickers, recordedOf, type Coin } from '../helpers';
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

/** Ticker of the coin on one exchange. Recording starts only when the user asks for it. */
export function ColumnPicker({ exchange, coin, markets, market, onChoose }: Props) {
  const adding = useAddMarket(onChoose);
  const stopping = useStopMarket();
  const isBusy = adding.isPending || stopping.isPending;
  const failure = adding.error ?? stopping.error;
  const venue = { exchange, type: coin.type };
  const { data: tickers, failureReason } = useQuery(tickersQuery(venue));
  const ofCoin = tickers?.filter((ticker) => ticker.base === coin.base) ?? [];
  const recorded = recordedOf(markets, exchange, coin);
  const offer = market ? undefined : defaultTicker(ofCoin, coin.base);

  /** A failure is shown until the next action. */
  const forgetFailure = () => {
    adding.reset();
    stopping.reset();
  };
  const choose = (symbol: string) => {
    forgetFailure();
    const known = recorded.find((item) => item.symbol === symbol);
    if (known) onChoose(known);
    else adding.mutate({ venue, symbol });
  };
  const stop = (stopped: Market) => {
    const message = `Stop recording ${stopped.symbol} on ${exchange}? Stored data stays.`;
    if (!window.confirm(message)) return;
    forgetFailure();
    stopping.mutate(stopped);
  };
  const isListed = ofCoin.length > 0 || recorded.length > 0;
  let absence = 'Loading…';
  if (!coin.base) absence = 'No coin chosen';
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
      {market && markets.length > 1 && (
        <button
          type="button"
          disabled={isBusy}
          aria-label={`Stop recording ${market.symbol}`}
          {...tip(`Stop recording ${market.symbol}. Stored data stays`)}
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
