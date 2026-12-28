import { useState } from 'react';
import type { Market, Venue } from '../../api';
import { Tiling, WindowMenu, type TileWindow } from '../../components';
import { createStore, useEscape } from '../../hooks';
import {
  ColumnToggles,
  FilterBar,
  chosenKey,
  minUsdOf,
  stepOf,
  stepOptions,
  useFilters,
  useReaction,
  type Filters,
} from '../../features/filters';
import { tapeWindow, useLayout, windowName, windowsOf } from '../../features/layout';
import {
  chosenAfter,
  LevelDetail,
  levelMarketsOf,
  standingChoice,
  type LevelChoice,
} from '../../features/levels';
import {
  absenceOfCoin,
  CoinPicker,
  exchangesOf,
  isChosenByTurnover,
  marketOf,
  useFollowMarkets,
} from '../../features/markets';
import { MarksPanel } from '../../features/marks';
import { StatusPanel } from '../../features/status';
import { LevelsBoard, type Column } from '../LevelsBoard';
import { LevelsSource, type LevelsState } from '../LevelsSource';
import { TapeHead } from '../TapeHead';
import { TapeWindow } from '../TapeWindow';
import styles from './Terminal.module.css';

interface Props {
  markets: Market[];
  venues: Venue[];
}

const note = (text: string) => <p className={`${styles.note} dim`}>{text}</p>;

/** Puts independent features together in windows. Features do not know about each other. */
export function Terminal({ markets, venues }: Props) {
  const { filters, update, updateView, updateMarket } = useFilters(markets);
  useFollowMarkets();
  const [choice, setChoice] = useState<LevelChoice | null>(null);
  /**
   * The level under the pointer or the focus in the levels window, and the last levels answer: read by the levels
   * window and the tapes themselves, so that hovering and new levels redraw nothing else.
   */
  const [hovered] = useState(() => createStore<number | null>(null));
  const [levels] = useState(() => createStore<LevelsState>({ data: undefined, error: undefined }));
  const { view, period, horizonMin } = filters;

  const exchanges = exchangesOf(venues, markets, view.type);
  const columns: Column[] = exchanges
    .filter((exchange) => !view.hidden.includes(exchange))
    .map((exchange) => ({
      exchange,
      market: marketOf(markets, exchange, view, view.chosen[chosenKey({ exchange, ...view })]),
    }));
  const shown = columns.flatMap(({ market }) => (market ? [market] : []));
  /** Marks, the remembered step and the reference of the alignment belong to the first market shown. */
  const primary = shown[0];
  const steps = stepOptions(shown);
  const step = primary && stepOf(steps, filters.markets[primary.id]);
  const reaction = useReaction(
    shown.map(({ id }) => id),
    step,
    filters.xBps,
  );
  const { xBps } = reaction;
  const query = step === undefined ? undefined : { period, step, xBps, horizonMin };

  /** Markets with levels: a market without the shared step keeps its column without them. */
  const levelMarkets = levelMarketsOf(
    columns.map(({ market }) => market),
    query?.step,
  );
  const reference = levelMarkets.find((id) => id !== null) ?? undefined;
  const selected = standingChoice(choice, reference, step, levelMarkets);
  const opened = selected && shown.find((market) => market.id === selected.market);
  // Forgotten for good: it does not come back with the old step or reference.
  if (selected !== choice) setChoice(null);
  useEscape(() => setChoice(null));

  const present = windowsOf(columns.map(({ exchange }) => exchange));
  const layout = useLayout(present);

  const change = (patch: Partial<Filters>) => {
    if ('period' in patch) setChoice(null);
    update(patch);
  };
  const changeStep = (next: number) => primary && updateMarket(primary.id, { step: next });
  // Built on the latest view: two quick choices in different columns both stay.
  const choose = (market: Market) =>
    updateView((latest) => ({ chosen: { ...latest.chosen, [chosenKey(market)]: market.id } }));
  const select = (clicked: LevelChoice) => {
    const next = chosenAfter(selected, clicked);
    setChoice(next);
    if (next && !layout.isOpen('detail')) layout.open('detail');
  };
  /** Closing the level detail also forgets the chosen level. */
  const close = (id: string) => {
    if (id === 'detail') setChoice(null);
    layout.close(id);
  };
  const setMinUsd = (market: number, minUsd: number) => updateMarket(market, { minUsd });

  let noMarks = view.base
    ? 'Record a ticker of this coin to add marks.'
    : 'Choose a coin and record its ticker to add marks.';
  if (isChosenByTurnover(view.type)) noMarks = absenceOfCoin(markets, view);

  const windows: Record<string, TileWindow> = {
    filters: {
      name: windowName('filters'),
      content: (
        <div className={styles.filters}>
          <FilterBar
            filters={filters}
            steps={steps}
            step={step}
            reaction={reaction}
            onChange={change}
            onStep={changeStep}
          >
            <CoinPicker venues={venues} markets={markets} coin={view} onChange={updateView} />
            <ColumnToggles
              exchanges={exchanges}
              hidden={view.hidden}
              onChange={(hidden) => updateView({ hidden })}
            />
          </FilterBar>
        </div>
      ),
    },
    levels: {
      name: windowName('levels'),
      content: (
        <LevelsBoard
          columns={columns}
          hasExchanges={exchanges.length > 0}
          markets={markets}
          coin={view}
          filters={filters}
          query={query}
          levelMarkets={levelMarkets}
          reference={reference}
          selected={selected}
          onSelect={select}
          onHover={hovered.set}
          onFollowPrice={(followPrice) => update({ followPrice })}
          levels={levels}
          onChoose={choose}
        />
      ),
    },
    status: {
      name: windowName('status'),
      content: <StatusPanel markets={shown} period={period} hasCoin={view.base !== ''} />,
    },
    detail: {
      name: windowName('detail'),
      content:
        selected && opened && query ? (
          <LevelDetail
            market={opened.id}
            exchange={opened.exchange}
            query={query}
            level={selected.level}
            labels={filters.labels}
          />
        ) : (
          note(
            'Click a level to list its large series and visits. Click it again or press Escape to let it go.',
          )
        ),
    },
    marks: {
      name: windowName('marks'),
      content: primary ? <MarksPanel market={primary} /> : note(noMarks),
    },
  };
  for (const { exchange, market } of columns) {
    const minUsd = market ? minUsdOf(filters.markets[market.id]) : 0;
    const id = tapeWindow(exchange);
    windows[id] = {
      name: windowName(id),
      renderTitle: (nameId) => (
        <TapeHead
          exchange={exchange}
          market={market}
          minUsd={minUsd}
          period={period}
          onMinUsd={setMinUsd}
          nameId={nameId}
        />
      ),
      content: market ? (
        <TapeWindow
          market={market}
          minUsd={minUsd}
          period={period}
          labels={filters.labels}
          step={query?.step}
          selected={selected}
          hovered={hovered}
          levels={levels}
        />
      ) : (
        note('Not recorded')
      ),
    };
  }

  return (
    <>
      <header className={styles.header}>
        <WindowMenu
          windows={present.map((id) => ({
            id,
            name: windowName(id),
            isOpen: layout.isOpen(id),
          }))}
          isDisabled={!layout.isReady}
          onToggle={(id, isOpen) => (isOpen ? layout.open(id) : close(id))}
          onReset={layout.reset}
        />
        {layout.isFailed && (
          <span className="error">Layout not loaded from the service, retrying</span>
        )}
        {layout.saveError && <span className="error">Layout not saved: {layout.saveError}</span>}
      </header>
      {reaction.isReady && (
        <LevelsSource levelMarkets={levelMarkets} query={query} levels={levels} />
      )}
      <Tiling
        root={layout.root}
        windows={windows}
        isLocked={!layout.isReady}
        onChange={layout.change}
        onClose={close}
        empty="Every window is closed. Open one from the Windows menu."
      />
    </>
  );
}
