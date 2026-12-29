import { useQuery } from '@tanstack/react-query';
import type { Market } from '../../../api';
import { SearchSelect, tip } from '../../../components';
import { findTickers, recordedOf, unitNote } from '../helpers';
import { tickersQuery } from '../queries';
import styles from './ColumnPicker.module.css';

interface Props {
  exchange: string;
  base: string;
  markets: Market[];
  /** The ticker the column shows, undefined when the exchange does not record the coin. */
  market: Market | undefined;
  onChoose: (market: Market) => void;
}

/** Ticker of the coin on one exchange, among the recorded ones. */
export function ColumnPicker({ exchange, base, markets, market, onChoose }: Props) {
  const { data: tickers } = useQuery(tickersQuery({ exchange, type: 'usdm' }));
  const recorded = recordedOf(markets, exchange, base);
  const symbols = recorded.map(({ symbol }) => symbol);
  // By symbol: the list of an exchange names a converted coin by its own unit.
  const ofCoin = tickers?.filter(({ symbol }) => symbols.includes(symbol)) ?? [];
  const unit = market && unitNote(market.scale);
  const choose = (symbol: string) => {
    const known = recorded.find((item) => item.symbol === symbol);
    if (known) onChoose(known);
  };

  return (
    <div className={styles.picker}>
      <strong>{exchange}</strong>
      {recorded.length ? (
        <SearchSelect
          label={`${exchange} ticker`}
          value={market?.symbol ?? ''}
          placeholder="Other ticker"
          search={(text) => findTickers(ofCoin, symbols, text)}
          empty="No such ticker"
          onChoose={choose}
        />
      ) : (
        <span className="dim">{base ? 'Not recorded' : 'No coin chosen'}</span>
      )}
      {unit && <small {...tip(unit.hint)}>{unit.text}</small>}
    </div>
  );
}
