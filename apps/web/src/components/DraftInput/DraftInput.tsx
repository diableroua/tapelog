import { useState } from 'react';

interface Props {
  value: string;
  /** Called on Enter or when focus leaves, only with a changed text. */
  onCommit: (text: string) => void;
  type?: 'text' | 'datetime-local';
  inputMode?: 'text' | 'decimal';
  placeholder?: string;
  className?: string;
  'aria-label'?: string;
}

/** Keeps unfinished text to itself, so redraws around it cannot erase it. Escape restores the value. */
export function DraftInput({ value, onCommit, ...rest }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      {...rest}
      value={draft ?? value}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={() => {
        if (draft !== null && draft !== value) onCommit(draft);
        setDraft(null);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') setDraft(null);
      }}
    />
  );
}
