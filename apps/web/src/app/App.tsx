import { Tooltip } from '../components';
import { useMarkets } from '../features/markets';
import { Terminal } from './Terminal';

/** Waits for the recorded tickers and the venues: everything else depends on them. */
export function App() {
  const { markets, venues, add, stop } = useMarkets();
  if (!markets || !venues) return <p>Connecting to the local service…</p>;
  return (
    <>
      <Terminal markets={markets} venues={venues} onAdd={add} onStop={stop} />
      <Tooltip />
    </>
  );
}
