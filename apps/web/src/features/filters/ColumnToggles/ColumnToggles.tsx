import styles from './ColumnToggles.module.css';

interface Props {
  exchanges: string[];
  hidden: string[];
  onChange: (hidden: string[]) => void;
}

/** A checkbox per exchange: unchecked ones have no column. */
export function ColumnToggles({ exchanges, hidden, onChange }: Props) {
  const toggle = (exchange: string, isShown: boolean) =>
    onChange(isShown ? hidden.filter((name) => name !== exchange) : [...hidden, exchange]);
  return (
    <div className={styles.toggles}>
      {exchanges.map((exchange) => (
        <label key={exchange}>
          <input
            type="checkbox"
            checked={!hidden.includes(exchange)}
            onChange={(event) => toggle(exchange, event.currentTarget.checked)}
          />
          {exchange}
        </label>
      ))}
    </div>
  );
}
