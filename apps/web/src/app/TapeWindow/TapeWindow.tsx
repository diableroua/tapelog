import { useMemo } from 'preact/hooks';
import type { Market } from '../../api';
import { useStore, type Store } from '../../hooks';
import type { Period } from '../../lib';
import { shiftOf } from '../../features/levels';
import { TapePanel } from '../../features/tape';
import type { LevelsState } from '../LevelsSource';

type Props = {
	market: Market;
	minUsd: number;
	period: Period;
	labels: boolean;
	/** Level step of the screen, undefined while unknown. */
	step: number | undefined;
	/** Reference level of the chosen level. */
	selected: number | null;
	/** Reference level under the pointer in the levels window. */
	hovered: Store<number | null>;
	levels: Store<LevelsState>;
};

/**
 * A tape with the rows at the highlighted level marked. Reads the hovered level and its shift itself, so that
 * hovering redraws only the tapes. None while the market's levels are missing: its shift is unknown.
 */
export function TapeWindow({ market, minUsd, period, labels, step, selected, hovered, levels }: Props) {
	const level = useStore(hovered, (value) => value) ?? selected;
	const shift = useStore(levels, ({ data }) => {
		const column = data?.columns.find((item) => item.market === market.id);
		return column && shiftOf(column);
	});
	const highlight = useMemo(
		() => (level === null || shift === undefined || step === undefined ? null : { level, step, shift }),
		[level, step, shift],
	);
	return <TapePanel market={market} minUsd={minUsd} period={period} labels={labels} highlight={highlight} />;
}
