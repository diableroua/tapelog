interface Props<T> {
  label: string;
  value: T;
  options: readonly T[];
  format: (value: T) => string;
  onChange: (value: T) => void;
}

export function Select<T extends string | number>({
  label,
  value,
  options,
  format,
  onChange,
}: Props<T>) {
  return (
    <label>
      {label}
      <select
        value={value}
        onChange={(event) => onChange(options[event.currentTarget.selectedIndex]!)}
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {format(option)}
          </option>
        ))}
      </select>
    </label>
  );
}
