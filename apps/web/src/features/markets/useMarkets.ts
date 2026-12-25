import { useEffect, useState } from 'react';
import { request, type Market, type Venue } from '../../api';

const RETRY_MS = 2000;

interface Recorded {
  markets: Market[];
  venues: Venue[];
}

/** Recorded tickers and the venues of connected exchanges. Both undefined until the service answers. */
export function useMarkets() {
  const [state, setState] = useState<Recorded>();
  useEffect(() => {
    let isActive = true;
    let timer: ReturnType<typeof setTimeout>;
    const load = () =>
      Promise.all([request<Market[]>('markets'), request<Venue[]>('venues')]).then(
        ([markets, venues]) => {
          if (isActive) setState({ markets, venues });
        },
        () => {
          if (isActive) timer = setTimeout(load, RETRY_MS);
        },
      );
    void load();
    return () => {
      isActive = false;
      clearTimeout(timer);
    };
  }, []);
  const setMarkets = (change: (markets: Market[]) => Market[]) =>
    setState((old) => old && { ...old, markets: change(old.markets) });

  return {
    markets: state?.markets,
    venues: state?.venues,
    /** Starts recording if needed. */
    add: async (venue: Venue, symbol: string): Promise<Market> => {
      const added = await request<Market>('markets', { ...venue, symbol }, 'POST');
      setMarkets((old) => [...old.filter((market) => market.id !== added.id), added]);
      return added;
    },
    stop: async ({ id }: Market): Promise<void> => {
      const left = await request<Market[]>('markets', { market: id }, 'DELETE');
      setMarkets(() => left);
    },
  };
}
