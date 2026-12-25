import { useMemo } from 'preact/hooks';
import type { Market } from '../../api';
import { useStore, type Store } from '../../hooks';
import type { Period } from '../../lib';
import { lineOf, shiftOf, type LevelChoice } from '../../features/levels';
import { TapePanel } from '../../features/tape';
import type { LevelsState } from '../LevelsSource';

interface Props {
  market: Market;
  minUsd: number;
  period: Period;
  labels: boolean;
  /** Level step of the screen, undefined while unknown. */
  step: number | undefined;
  selected: LevelChoice | null;
  /** Reference level under the pointer or the keyboard focus in the levels window. */
  hovered: Store<number | null>;
  levels: Store<LevelsState>;
}

/**
 * A tape with the series at the level pointed at, else at the chosen one, marked. Reads the hovered level and its
 * shift itself, so that hovering redraws only the tapes. None while the market's levels are missing: its shift is unknown.
 */
export function TapeWindow({
  market,
  minUsd,
  period,
  labels,
  step,
  selected,
  hovered,
  levels,
}: Props) {
  const pointed = useStore(hovered, (value) => value);
  const chosen = useStore(levels, ({ data }) => selected && lineOf(selected, data));
  const level = pointed ?? chosen;
  const isChosen = level === chosen;
  const shift = useStore(levels, ({ data }) => {
    const column = data?.columns.find((item) => item.market === market.id);
    return column && shiftOf(column);
  });
  const highlight = useMemo(
    () =>
      level === null || shift === undefined || step === undefined
        ? null
        : { level, step, shift, isChosen },
    [level, step, shift, isChosen],
  );
  return (
    <TapePanel
      market={market}
      minUsd={minUsd}
      period={period}
      labels={labels}
      highlight={highlight}
    />
  );
}
