import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createStore, useStore } from '../../hooks';
import { NO_TIP, nextTip, type TipEvent, type TipState } from './helpers';
import styles from './Tooltip.module.css';

const DELAY_MS = 400;
const TIPPED = '[data-tip]';

/** The tooltip of an element; a grid cell reached with the keys shows those of its content. */
function textOf(element: HTMLElement): string {
  if (element.dataset.tip) return element.dataset.tip;
  const inner = [...element.querySelectorAll<HTMLElement>(TIPPED)].map((item) => item.dataset.tip);
  return [...new Set(inner)].filter(Boolean).join('\n');
}

/**
 * The one tooltip of the page, for every element with `tip()`: under the pointer or focused with the keys. Never takes
 * the pointer. Closes when the pointer or the focus leaves, on a click and on a key.
 */
export function Tooltip() {
  const box = useRef<HTMLDivElement>(null);
  // The page sends events all the time, and most leave the state as it was. A store redraws nothing for them, while
  // `useReducer` would call this component for each.
  const [state] = useState(() => createStore<TipState<HTMLElement>>(NO_TIP));
  const { anchor, text, phase } = useStore(state, (value) => value);
  const send = useCallback(
    (event: TipEvent<HTMLElement>) => state.set(nextTip(state.get(), event)),
    [state],
  );

  useEffect(() => {
    const controller = new AbortController();
    const on = <K extends keyof DocumentEventMap>(
      type: K,
      listener: (event: DocumentEventMap[K]) => void,
    ) => document.addEventListener(type, listener, { signal: controller.signal, capture: true });
    /** A click also focuses, but the pointer is there already. */
    let isByKey = false;
    const enter = (by: 'pointer' | 'focus', target: HTMLElement | null) => {
      const found = target && textOf(target);
      send(found ? { type: 'enter', by, anchor: target, text: found } : { type: 'leave', by });
    };
    const tipped = (event: Event, selector: string) =>
      (event.target as Element).closest<HTMLElement>(selector);

    on('pointerover', (event) => event.buttons === 0 && enter('pointer', tipped(event, TIPPED)));
    on(
      'pointerout',
      (event) => event.relatedTarget === null && send({ type: 'leave', by: 'pointer' }),
    );
    on(
      'focusin',
      (event) => isByKey && enter('focus', tipped(event, `${TIPPED}, [role='gridcell']`)),
    );
    on('focusout', () => send({ type: 'leave', by: 'focus' }));
    on('pointerdown', () => {
      isByKey = false;
      send({ type: 'dismiss' });
    });
    on('keydown', () => {
      isByKey = true;
      send({ type: 'dismiss' });
    });
    return () => controller.abort();
  }, [send]);

  useLayoutEffect(() => {
    if (!anchor) return undefined;
    anchor.style.setProperty('anchor-name', '--tooltip');
    // An element that went away has no text left to show.
    const check = () => send({ type: 'text', text: anchor.isConnected ? textOf(anchor) : '' });
    const observer = new MutationObserver(check);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-tip'],
    });
    return () => {
      observer.disconnect();
      anchor.style.removeProperty('anchor-name');
    };
  }, [anchor, send]);

  useEffect(() => {
    if (!anchor || phase !== 'waiting') return undefined;
    const timer = setTimeout(() => send({ type: 'delayed' }), DELAY_MS);
    return () => clearTimeout(timer);
  }, [anchor, phase, send]);

  useLayoutEffect(() => {
    if (phase === 'open') box.current!.showPopover();
    else box.current!.hidePopover();
  }, [phase]);

  return (
    <div ref={box} popover="manual" role="tooltip" className={styles.tooltip}>
      {text}
    </div>
  );
}
