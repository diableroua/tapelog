import { useEffect, useState } from 'preact/hooks';
import { request, type Market, type MarketType } from '../../api';

const RETRY_MS = 2000;

/** Recorded tickers. undefined until the service answers. */
export function useMarkets() {
	const [markets, setMarkets] = useState<Market[]>();
	useEffect(() => {
		let timer: ReturnType<typeof setTimeout>;
		const load = () =>
			request<Market[]>('markets').then(setMarkets, () => void (timer = setTimeout(load, RETRY_MS)));
		void load();
		return () => clearTimeout(timer);
	}, []);

	return {
		markets,
		/** Starts recording if needed. */
		add: async (type: MarketType, symbol: string): Promise<Market> => {
			const added = await request<Market>('markets', { type, symbol }, 'POST');
			setMarkets((old = []) => [...old.filter((market) => market.id !== added.id), added]);
			return added;
		},
		stop: async ({ id }: Market): Promise<Market[]> => {
			const left = await request<Market[]>('markets', { market: id }, 'DELETE');
			setMarkets(left);
			return left;
		},
	};
}
