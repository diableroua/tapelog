import { useState } from 'preact/hooks';
import { MARKET_TYPES, request, type Market, type MarketType, type Ticker, type Venue } from '../../../api';
import { ButtonGroup, SearchSelect, Select } from '../../../components';
import { usePolling } from '../../../hooks';
import { TYPE_NAMES } from '../../../lib';
import { exchangesOf, findTickers, isOfVenue, marketOfVenue, venueOfType } from '../helpers';
import styles from './MarketPicker.module.css';

const REFRESH_MS = 10 * 60_000;

type Props = {
	markets: Market[];
	selected: Market;
	onSelect: (market: Market) => void;
	onAdd: (venue: Venue, symbol: string) => Promise<Market>;
	onStop: (market: Market) => Promise<Market[]>;
};

/**
 * Type of market, exchange, then a ticker there. Choosing a new ticker starts its recording.
 * The exchange choice is temporary: the multi-exchange screen will show all exchanges at once.
 */
export function MarketPicker({ markets, selected, onSelect, onAdd, onStop }: Props) {
	/** Set while the chosen venue has nothing recorded and waits for a ticker. */
	const [pendingVenue, setPendingVenue] = useState<Venue | null>(null);
	const [isBusy, setIsBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const venue = pendingVenue ?? { exchange: selected.exchange, type: selected.type };
	const { data: venues = [] } = usePolling(() => request<Venue[]>('venues'), REFRESH_MS, 'venues');
	const { data: tickers, error } = usePolling(
		() => request<Ticker[]>('tickers', venue),
		REFRESH_MS,
		`${venue.exchange}:${venue.type}`,
	);
	const recorded = markets.filter((market) => isOfVenue(market, venue));

	const select = (market: Market) => {
		setPendingVenue(null);
		setFailure(null);
		onSelect(market);
	};
	const changeVenue = (next: Venue) => {
		const market = isOfVenue(selected, next) ? selected : marketOfVenue(markets, next, selected);
		if (market) select(market);
		else setPendingVenue(next);
	};
	const changeType = (type: MarketType) => changeVenue(venueOfType(venues, type, venue.exchange));
	const changeExchange = (exchange: string) => changeVenue({ exchange, type: venue.type });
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
		void run(async () => recorded.find((market) => market.symbol === symbol) ?? onAdd(venue, symbol));
	const stop = () =>
		void run(async () => {
			const left = await onStop(selected);
			return marketOfVenue(left, venue, selected) ?? left[0];
		});

	return (
		<div class={styles.picker}>
			<ButtonGroup
				value={venue.type}
				options={MARKET_TYPES}
				format={(id) => TYPE_NAMES[id]}
				onChange={changeType}
			/>
			<Select
				label="Exchange"
				value={venue.exchange}
				options={exchangesOf(venues, venue)}
				format={String}
				onChange={changeExchange}
			/>
			<SearchSelect
				label="Ticker"
				value={pendingVenue ? '' : selected.symbol}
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
			{!pendingVenue && markets.length > 1 && (
				<button disabled={isBusy} title={`Stop recording ${selected.symbol}. Stored data stays`} onClick={stop}>
					×
				</button>
			)}
			{failure && <span class="error">{failure}</span>}
		</div>
	);
}
