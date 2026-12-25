/** What a tooltip belongs to: the element under the pointer or the one reached with the keys. */
type Source = 'pointer' | 'focus';

/** `waiting` until the delay ends; `dismissed` by a click or a key until another element is entered. */
export interface TipState<E> {
  anchor: E | null;
  by: Source | null;
  text: string;
  phase: 'waiting' | 'open' | 'dismissed';
}

export type TipEvent<E> =
  | { type: 'enter'; by: Source; anchor: E; text: string }
  | { type: 'leave'; by: Source }
  /** The text of the current element, checked again after the page changed. */
  | { type: 'text'; text: string }
  | { type: 'delayed' }
  | { type: 'dismiss' };

export const NO_TIP: TipState<never> = { anchor: null, by: null, text: '', phase: 'waiting' };

/**
 * The tooltip stays open for as long as its element is entered, whatever changes on the page: only its text follows.
 * Entering another element while one is open shows the new one at once. The same state means nothing to redraw.
 */
export function nextTip<E>(state: TipState<E>, event: TipEvent<E>): TipState<E> {
  switch (event.type) {
    case 'enter': {
      const { by, anchor, text } = event;
      if (anchor === state.anchor) return state;
      return { anchor, by, text, phase: state.phase === 'open' ? 'open' : 'waiting' };
    }
    case 'leave':
      return event.by === state.by ? NO_TIP : state;
    case 'text':
      if (!event.text) return NO_TIP;
      return event.text === state.text ? state : { ...state, text: event.text };
    case 'delayed':
      return state.anchor && state.phase === 'waiting' ? { ...state, phase: 'open' } : state;
    case 'dismiss':
      return state.anchor ? { ...state, phase: 'dismissed' } : state;
    default:
      return event satisfies never;
  }
}

/**
 * Gives an element a tooltip, also as its description for a screen reader. Used instead of `title`: the browser hides
 * a native tooltip when its text changes and after 10 s.
 */
export const tip = (text: string | undefined) => ({ 'data-tip': text, 'aria-description': text });
