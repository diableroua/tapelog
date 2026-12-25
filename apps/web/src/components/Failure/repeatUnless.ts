/** Calls `action` every `everyMs`, except when `isHeld` says not to at that moment. Returns what ends it. */
export function repeatUnless(isHeld: () => boolean, action: () => void, everyMs: number) {
  const timer = setInterval(() => {
    if (!isHeld()) action();
  }, everyMs);
  return () => clearInterval(timer);
}
