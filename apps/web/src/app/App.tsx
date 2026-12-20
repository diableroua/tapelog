import { useMarkets } from '../features/markets';
import { Terminal } from './Terminal';

/** Waits for the list of recorded tickers: everything else depends on it. */
export function App() {
	const { markets, add, stop } = useMarkets();
	if (!markets) return <p>Connecting to the local service…</p>;
	return <Terminal markets={markets} onAdd={add} onStop={stop} />;
}
