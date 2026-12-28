import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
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
}

/** A choice from a list too long to look through. */
export function SearchSelect({ label, value, placeholder, search, empty, onChoose, mark }: Props) {
  /** The typed text, null while closed. */
  const [text, setText] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const isOpen = text !== null;
  const options = isOpen ? search(text) : [];

  useLayoutEffect(() => {
    list.current?.showPopover();
  }, [isOpen]);
  // In braces: some browsers return a promise here, and React takes what an effect returns for its cleanup.
  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const open = (next: string) => {
    setText(next);
    setActive(0);
  };
  const choose = (option: Option | undefined) => {
    if (!option) return;
    input.current?.blur();
    onChoose(option.value);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter') choose(options[active]);
    else if (event.key === 'Escape') input.current?.blur();
    else if (event.key === 'ArrowDown') setActive(Math.min(active + 1, options.length - 1));
    else if (event.key === 'ArrowUp') setActive(Math.max(active - 1, 0));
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
        spellCheck={false}
        placeholder={isOpen && value ? value : placeholder}
        value={text ?? value}
        onFocus={() => open('')}
        onBlur={() => setText(null)}
        onChange={(event) => open(event.currentTarget.value)}
        onKeyDown={onKeyDown}
      />
      {mark && <span className={styles.mark}>{mark}</span>}
      {isOpen && (
        // Open while the field has the focus, so a manual popover. A press on it keeps the focus in the field,
        // so that a click is not lost with the list.
        <ul
          ref={list}
          id={listId}
          popover="manual"
          className={styles.list}
          role="listbox"
          onPointerDown={(event) => event.preventDefault()}
        >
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
      )}
    </div>
  );
}
