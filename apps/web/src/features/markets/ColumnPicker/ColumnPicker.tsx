import { useState } from 'react';
import type { Market, Venue } from '../../../api';
import { SearchSelect, tip } from '../../../components';
import { usePolling } from '../../../hooks';
import { defaultTicker, findTickers, recordedOf, type Coin } from '../helpers';
import { TICKERS_REFRESH_MS, loadTickers } from '../tickers';
import styles from './ColumnPicker.module.css';

interface Props {
  exchange: string;
  coin: Coin;
  markets: Market[];
  /** The ticker the column shows, undefined when the exchange does not record the coin. */
  market: Market | undefined;
  onChoose: (market: Market) => void;
  onAdd: (venue: Venue, symbol: string) => Promise<Market>;
  onStop: (market: Market) => Promise<void>;
}

/** Ticker of the coin on one exchange. Recording starts only when the user asks for it. */
export function ColumnPicker({ exchange, coin, markets, market, onChoose, onAdd, onStop }: Props) {
  const [isBusy, setIsBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const venue = { exchange, type: coin.type };
  const { data: tickers, error } = usePolling(
    () => loadTickers(venue),
    TICKERS_REFRESH_MS,
    `${exchange}:${coin.type}`,
  );
  const ofCoin = tickers?.filter((ticker) => ticker.base === coin.base) ?? [];
  const recorded = recordedOf(markets, exchange, coin);
  const offer = market ? undefined : defaultTicker(ofCoin, coin.base);

  const run = async (work: () => Promise<void>) => {
    setIsBusy(true);
    setFailure(null);
    try {
      await work();
    } catch (reason) {
      setFailure(String(reason));
    } finally {
      setIsBusy(false);
    }
  };
  const choose = (symbol: string) => {
    void run(async () =>
      onChoose(recorded.find((item) => item.symbol === symbol) ?? (await onAdd(venue, symbol))),
    );
  };
  const stop = (stopped: Market) => {
    const message = `Stop recording ${stopped.symbol} on ${exchange}? Stored data stays.`;
    if (window.confirm(message)) void run(() => onStop(stopped));
  };
  const isListed = ofCoin.length > 0 || recorded.length > 0;
  let absence = 'Loading…';
  if (tickers) absence = 'Not listed';
  else if (error) absence = 'Cannot load tickers';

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
      {failure && <span className="error">{failure}</span>}
    </div>
  );
}
