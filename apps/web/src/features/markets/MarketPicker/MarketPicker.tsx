import { useState } from 'preact/hooks';
import { MARKET_TYPES, request, type Market, type MarketType, type Ticker } from '../../../api';
import { ButtonGroup, SearchSelect } from '../../../components';
import { usePolling } from '../../../hooks';
import { TYPE_NAMES } from '../../../lib';
import { findTickers, marketOfType } from '../helpers';
import styles from './MarketPicker.module.css';

const REFRESH_MS = 10 * 60_000;

type Props = {
	markets: Market[];
	selected: Market;
	onSelect: (market: Market) => void;
	onAdd: (type: MarketType, symbol: string) => Promise<Market>;
	onStop: (market: Market) => Promise<Market[]>;
};

/** Type of market, then a ticker of that type. Choosing a new ticker starts its recording. */
export function MarketPicker({ markets, selected, onSelect, onAdd, onStop }: Props) {
	/** Set while the chosen type has nothing recorded and waits for a ticker. */
	const [pendingType, setPendingType] = useState<MarketType | null>(null);
	const [isBusy, setIsBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const type = pendingType ?? selected.type;
	const { data: tickers, error } = usePolling(() => request<Ticker[]>('tickers', { type }), REFRESH_MS, type);
	const recorded = markets.filter((market) => market.type === type);

	const select = (market: Market) => {
		setPendingType(null);
		setFailure(null);
		onSelect(market);
	};
	const changeType = (next: MarketType) => {
		const market = next === selected.type ? selected : marketOfType(markets, next, selected);
		if (market) select(market);
		else setPendingType(next);
	};
	const run = async (work: () => Promise<Market | undefined>) => {
		setIsBusy(true);
		try {
			const market = await work();
			if (market) select(market);
		} catch (reason) {
			setFailure(String(reason));
		} finally {
			setIsBusy(false);
		}
	};
	const choose = (symbol: string) =>
		void run(async () => recorded.find((market) => market.symbol === symbol) ?? onAdd(type, symbol));
	const stop = () =>
		void run(async () => {
			const left = await onStop(selected);
			return marketOfType(left, selected.type, selected) ?? left[0];
		});

	return (
		<div class={styles.picker}>
			<ButtonGroup value={type} options={MARKET_TYPES} format={(id) => TYPE_NAMES[id]} onChange={changeType} />
			<SearchSelect
				label="Ticker"
				value={pendingType ? '' : selected.symbol}
				placeholder={isBusy ? 'Starting…' : 'Choose a ticker'}
				search={(text) =>
					findTickers(
						tickers ?? [],
						recorded.map((market) => market.symbol),
						text,
					)
				}
				empty={tickers ? 'No such ticker' : error ? 'Cannot load tickers' : 'Loading…'}
				onChoose={choose}
			/>
			{!pendingType && markets.length > 1 && (
				<button disabled={isBusy} title={`Stop recording ${selected.symbol}. Stored data stays`} onClick={stop}>
					×
				</button>
			)}
			{failure && <span class="error">{failure}</span>}
		</div>
	);
}
