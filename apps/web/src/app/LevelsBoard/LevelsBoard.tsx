import type { CSSProperties } from 'react';
import type { Market } from '../../api';
import { useStore, type Store } from '../../hooks';
import { TYPE_NAMES } from '../../lib';
import type { Filters } from '../../features/filters';
import { LevelsGrid, lineOf, type LevelChoice, type LevelQuery } from '../../features/levels';
import { absenceOfCoin, isChosenByTurnover, type Coin } from '../../features/markets';
import { Ticker } from '../../features/status';
import { ColumnHead } from '../ColumnHead';
import type { LevelsState } from '../LevelsSource';
import styles from './LevelsBoard.module.css';

/** One exchange on the screen, with the ticker of the coin it shows, if it records one. */
export interface Column {
  exchange: string;
  market: Market | undefined;
}

interface Props {
  columns: Column[];
  /** False when no connected exchange offers the type and none of it is recorded. */
  hasExchanges: boolean;
  markets: Market[];
  coin: Coin;
  filters: Filters;
  /** Undefined while the step is unknown: then no column has levels. */
  query: LevelQuery | undefined;
  /** Market with levels of each column, null for a column without the shared step. */
  levelMarkets: (number | null)[];
  /** The first of them. */
  reference: number | undefined;
  selected: LevelChoice | null;
  onSelect: (choice: LevelChoice) => void;
  onHover: (level: number | null) => void;
  onFollowPrice: (followPrice: boolean) => void;
  levels: Store<LevelsState>;
  onChoose: (market: Market) => void;
}

/** The levels window: the summary on the left, then a column per exchange, its header over its levels. */
export function LevelsBoard({
  columns,
  hasExchanges,
  markets,
  coin,
  filters,
  query,
  levelMarkets,
  reference,
  selected,
  onSelect,
  onHover,
  onFollowPrice,
  levels,
  onChoose,
}: Props) {
  const { data: view, error } = useStore(levels, (value) => value);
  const primary = columns.find(({ market }) => market)?.market;
  const columnOf = (market: Market) => view?.columns.find((column) => column.market === market.id);
  let nothing = `No connected exchange offers ${TYPE_NAMES[coin.type]} markets. Choose another type.`;
  if (columns.length && isChosenByTurnover(coin.type)) {
    nothing = absenceOfCoin(markets, coin);
  } else if (columns.length && !coin.base) {
    nothing =
      'Nothing is recorded yet. Choose a coin in the filters, then start recording it in a column above.';
  } else if (columns.length) {
    nothing = `${coin.base} is not recorded on the exchanges shown. Start recording it in a column above.`;
  } else if (hasExchanges) nothing = 'Every exchange is hidden. Tick one in the filters.';

  return (
    <div className={styles.board} style={{ '--columns': columns.length } as CSSProperties}>
      <div className={styles.head}>
        {primary ? <Ticker market={primary} /> : <strong>{coin.base}</strong>}
        <small>Summary: aligned exchanges added up</small>
      </div>
      {columns.map(({ exchange, market }, i) => (
        <ColumnHead
          // A new coin starts the column over: a pending start or a failure belongs to the old one.
          key={`${exchange}:${coin.type}:${coin.base}`}
          exchange={exchange}
          coin={coin}
          markets={markets}
          market={market}
          column={market && columnOf(market)}
          isReference={market !== undefined && market.id === reference}
          hasLevels={levelMarkets[i] !== null}
          onChoose={onChoose}
        />
      ))}
      {reference === undefined || !query ? (
        <p className={styles.nothing}>{nothing}</p>
      ) : (
        <LevelsGrid
          // Levels of another step or reference are other prices: focus and highlight start over.
          key={`${reference}:${query.step}`}
          view={view}
          error={error}
          columns={levelMarkets}
          exchanges={columns.map(({ exchange }) => exchange)}
          reference={reference}
          period={query.period}
          step={query.step}
          rangePct={filters.rangePct}
          followPrice={filters.followPrice}
          onFollowPrice={onFollowPrice}
          labels={filters.labels}
          selected={selected && lineOf(selected, view)}
          onHover={onHover}
          onSelect={onSelect}
        />
      )}
    </div>
  );
}
