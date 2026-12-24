import { useEffect, useRef } from 'preact/hooks';

/** Fields that use Escape themselves. A checkbox does not. */
const FIELDS = 'input:not([type="checkbox"]), select, textarea';

/** Calls `action` on Escape, wherever the focus is, unless a field, an open menu or a drag takes the key. */
export function useEscape(action: () => void) {
	const latest = useRef(action);
	latest.current = action;
	useEffect(() => {
		const onKeyDown = ({ key, target, defaultPrevented }: KeyboardEvent) => {
			if (key !== 'Escape' || defaultPrevented) return;
			if (target instanceof Element && target.matches(FIELDS)) return;
			if (document.querySelector('[popover="auto"]:popover-open')) return;
			latest.current();
		};
		addEventListener('keydown', onKeyDown);
		return () => removeEventListener('keydown', onKeyDown);
	}, []);
}
