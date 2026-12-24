import { useLayoutEffect, useRef } from 'preact/hooks';
import { nextScroll, type ScrollState } from './helpers';

/**
 * Scrolls the grid to the line of the price: by itself once for new levels or another range, see `nextScroll`, and
 * then only when asked. `userActed` tells that the user started to use the grid.
 */
export function useScrollToPrice(rangePct: number, isLoaded: boolean, hasPrice: boolean) {
	const grid = useRef<HTMLDivElement>(null);
	const state = useRef<ScrollState>({ rangePct, phase: 'loading' });
	const goToPrice = () => {
		const cell = grid.current?.querySelector<HTMLElement>('[aria-current]');
		if (cell && grid.current) grid.current.scrollTop = cell.offsetTop - grid.current.clientHeight / 2;
	};
	useLayoutEffect(() => {
		state.current = nextScroll(state.current, { type: 'rows', rangePct, isLoaded, hasPrice });
		if (state.current.phase === 'go') goToPrice();
	}, [rangePct, isLoaded, hasPrice]);
	const userActed = () => {
		state.current = nextScroll(state.current, { type: 'user' });
	};
	return { grid, goToPrice, userActed };
}
