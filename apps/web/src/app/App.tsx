'use client';

import { Tooltip } from '../components';
import { useMarkets } from '../features/markets';
import { useIsHydrated } from '../hooks';
import { Terminal } from './Terminal';
import { TerminalShell } from './TerminalShell';

/** Waits for the recorded tickers and the exchanges: everything else depends on them. */
export function App() {
  const { markets, exchanges } = useMarkets();
  const isHydrated = useIsHydrated();
  if (!markets || !exchanges) return <p>Connecting to the local service…</p>;
  if (!isHydrated) return <TerminalShell markets={markets} connected={exchanges} />;
  return (
    <>
      <Terminal markets={markets} connected={exchanges} />
      <Tooltip />
    </>
  );
}
