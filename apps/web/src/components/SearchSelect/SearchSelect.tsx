import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { highlightedIndex } from './helpers';
import styles from './SearchSelect.module.css';

interface Option {
  value: string;
  note: string;
}

interface Props {
  label: string;
  /** Shown while the list is closed. */
  value: string;
  placeholder: string;
  /** Options for the typed text, the best first. */
  search: (text: string) => Option[];
  /** Shown instead of an empty list. */
  empty: string;
  /** Nothing is chosen until the user clicks an option or presses Enter on it. */
  onChoose: (value: string) => void;
  /** A small sign about the field, shown over its right end: nothing around the field moves for it. */
  mark?: ReactNode;
  /** A line below the options, which cannot be chosen. It describes the field while the list is open. */
  note?: string | undefined;
}

/** So that a press leaves the focus in the field, and a click is not lost with the list. */
const keepFocus = (event: PointerEvent) => event.preventDefault();

/** A choice from a list too long to look through. */
export function SearchSelect({
  label,
  value,
  placeholder,
  search,
  empty,
  onChoose,
  mark,
  note,
}: Props) {
  /** The typed text, null while closed. */
  const [text, setText] = useState<string | null>(null);
  /** The value of the highlighted option: new data can move it to another row. */
  const [highlighted, setHighlighted] = useState<string | null>(null);
  /** Counts what the user did to the highlight. */
  const [moves, setMoves] = useState(0);
  const listId = useId();
  const noteId = useId();
  const input = useRef<HTMLInputElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const isOpen = text !== null;
  const options = isOpen ? search(text) : [];
  const active = highlightedIndex(options, highlighted);
  // Remembered as soon as it is shown, also the first row that nobody moved to.
  const shown = options[active]?.value ?? null;
  if (shown !== highlighted) setHighlighted(shown);

  useLayoutEffect(() => {
    popover.current?.showPopover();
  }, [isOpen]);
  // Only after the user's own move: under new data the list stays where it was scrolled to.
  // In braces: some browsers return a promise here, and React takes what an effect returns for its cleanup.
  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [moves]);

  const highlight = (next: string | null) => {
    setHighlighted(next);
    setMoves(moves + 1);
  };
  const open = (next: string) => {
    setText(next);
    highlight(null);
  };
  const highlightRow = (row: number) => highlight(options[row]?.value ?? null);
  const choose = (option: Option | undefined) => {
    if (!option) return;
    input.current?.blur();
    onChoose(option.value);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter') choose(options[active]);
    else if (event.key === 'Escape') input.current?.blur();
    else if (event.key === 'ArrowDown') highlightRow(Math.min(active + 1, options.length - 1));
    else if (event.key === 'ArrowUp') highlightRow(Math.max(active - 1, 0));
    else return;
    event.preventDefault();
  };

  return (
    <div className={styles.box}>
      <input
        ref={input}
        className={`${styles.input} ${mark ? styles.marked : ''}`}
        role="combobox"
        aria-label={label}
        aria-expanded={isOpen}
        aria-controls={isOpen ? listId : undefined}
        aria-describedby={isOpen && note ? noteId : undefined}
        spellCheck={false}
        placeholder={isOpen && value ? value : placeholder}
        value={text ?? value}
        onFocus={() => open('')}
        onBlur={() => setText(null)}
        onChange={(event) => open(event.currentTarget.value)}
        onKeyDown={onKeyDown}
      />
      {mark && (
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- the keys open the list from the field
        <span
          className={styles.mark}
          onPointerDown={keepFocus}
          onClick={() => input.current?.focus()}
        >
          {mark}
        </span>
      )}
      {isOpen && (
        // Open while the field has the focus, so a manual popover.
        <div ref={popover} popover="manual" className={styles.popover} onPointerDown={keepFocus}>
          <ul ref={list} id={listId} className={styles.list} role="listbox">
            {options.map((option, i) => (
              // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- the field keeps the focus and takes the keys
              <li
                key={option.value}
                className={`${styles.option} ${i === active ? styles.active : ''}`}
                role="option"
                aria-selected={i === active}
                onClick={() => choose(option)}
              >
                {option.value} <small>{option.note}</small>
              </li>
            ))}
            {!options.length && <li className={`${styles.option} dim`}>{empty}</li>}
          </ul>
          {note && (
            <p id={noteId} className={`${styles.note} dim`}>
              {note}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
