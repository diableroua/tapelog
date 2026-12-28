import { tip } from '../Tooltip';

/** A warning sign that takes the same room whatever it has to say, which its tooltip tells. */
export function WarningMark({ tone, text }: { tone: 'warn' | 'error'; text: string }) {
  return (
    <span className={tone} role="img" aria-label="Warning" {...tip(text)}>
      ⚠
    </span>
  );
}
