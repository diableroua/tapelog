/** Elements that take keys as text or a choice. A checkbox takes only Space. */
const FIELDS = 'input:not([type="checkbox"]), select, textarea';

/** Whether a key pressed in the element belongs to it, so that shortcuts leave it alone. */
export const isField = (target: EventTarget | null) =>
  target instanceof Element && target.matches(FIELDS);
