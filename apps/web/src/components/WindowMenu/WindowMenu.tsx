import styles from './WindowMenu.module.css';

const ID = 'window-menu';

interface Props {
  windows: { id: string; name: string; isOpen: boolean }[];
  /** Nothing can be changed. */
  isDisabled: boolean;
  onToggle: (id: string, isOpen: boolean) => void;
  onReset: () => void;
}

/** Opens and closes windows, and puts them all back where they were at first. Closes on a click outside. */
export function WindowMenu({ windows, isDisabled, onToggle, onReset }: Props) {
  return (
    <>
      <button type="button" className={styles.button} popoverTarget={ID} disabled={isDisabled}>
        Windows
      </button>
      <div id={ID} popover="auto" className={styles.list}>
        {windows.map(({ id, name, isOpen }) => (
          <label key={id}>
            <input
              type="checkbox"
              checked={isOpen}
              onChange={(event) => onToggle(id, event.currentTarget.checked)}
            />
            {name}
          </label>
        ))}
        <button type="button" onClick={onReset}>
          Reset layout
        </button>
      </div>
    </>
  );
}
