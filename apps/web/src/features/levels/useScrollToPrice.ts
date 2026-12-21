import { useLayoutEffect, useRef } from 'preact/hooks';

/**
 * Scrolls the grid to the line of the price: by itself once for each key, when that line is there, and then only
 * when asked. The price arrives with the live stream, the rows with the poll, so the line can come later than the key.
 */
export function useScrollToPrice(key: string, hasPrice: boolean) {
	const grid = useRef<HTMLDivElement>(null);
	const scrolledKey = useRef<string | null>(null);
	const goToPrice = () => {
		const cell = grid.current?.querySelector<HTMLElement>('[aria-current]');
		if (cell && grid.current) grid.current.scrollTop = cell.offsetTop - grid.current.clientHeight / 2;
	};
	useLayoutEffect(() => {
		if (!hasPrice || scrolledKey.current === key) return;
		scrolledKey.current = key;
		goToPrice();
	}, [key, hasPrice]);
	return { grid, goToPrice };
}
