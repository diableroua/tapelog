import styles from './ButtonGroup.module.css';

interface Props<T> {
  value: T;
  options: readonly T[];
  format?: (value: T) => string;
  onChange: (value: T) => void;
}

/** One choice out of a few, all visible. */
export function ButtonGroup<T extends string | number>({
  value,
  options,
  format = String,
  onChange,
}: Props<T>) {
  return (
    <div className={styles.group}>
      {options.map((option) => (
        <button
          type="button"
          key={option}
          className={option === value ? styles.active : ''}
          aria-pressed={option === value}
          onClick={() => option !== value && onChange(option)}
        >
          {format(option)}
        </button>
      ))}
    </div>
  );
}
