import { useRef } from 'preact/hooks';

/**
 * The level to highlight across the screen: the one under the pointer, else the one focused with the keys.
 * Reports only changes.
 */
export function useHighlight(onChange: (level: number | null) => void) {
	const state = useRef({
		pointed: null as number | null,
		focused: null as number | null,
		shown: null as number | null,
	});
	const report = () => {
		const level = state.current.pointed ?? state.current.focused;
		if (level !== state.current.shown) onChange((state.current.shown = level));
	};
	return {
		point: (level: number | null) => {
			state.current.pointed = level;
			report();
		},
		focus: (level: number | null) => {
			state.current.focused = level;
			report();
		},
	};
}
