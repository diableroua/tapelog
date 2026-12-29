import type { CoinsView, Market, Ticker } from '../../api';
import { dayTime, usd } from '../../lib';

const MAX_OPTIONS = 50;

const turnoverNote = (volumeUsd: number | null) =>
  volumeUsd === null ? '' : `${usd(volumeUsd)} / 24h`;

/**
 * Recorded tickers containing the text, by volume. They are offered even when the exchange does not list them or does not
 * answer. Looked up by symbol: the list of an exchange names a converted coin by its own unit.
 */
export function findTickers(
  tickers: Pick<Ticker, 'symbol' | 'volumeUsd'>[],
  recorded: string[],
  text: string,
) {
  const query = text.trim().toUpperCase();
  const volumes = new Map(tickers.map(({ symbol, volumeUsd }) => [symbol, volumeUsd]));
  return recorded
    .filter((symbol) => symbol.toUpperCase().includes(query))
    .map((symbol) => ({ symbol, volumeUsd: volumes.get(symbol) ?? null }))
    .sort((a, b) => (b.volumeUsd ?? 0) - (a.volumeUsd ?? 0))
    .slice(0, MAX_OPTIONS)
    .map(({ symbol, volumeUsd }) => ({ value: symbol, note: turnoverNote(volumeUsd) }));
}

/** Recorded coins containing the text: those starting with it first, then by turnover on Binance, an unknown one last. */
export function findRecordedCoins(markets: Market[], coins: CoinsView['coins'], text: string) {
  const query = text.trim().toUpperCase();
  const turnover = new Map(coins.map(({ base, volumeUsd }) => [base, volumeUsd]));
  const exchanges = new Map<string, Set<string>>();
  for (const { base, exchange } of markets)
    exchanges.set(base, (exchanges.get(base) ?? new Set()).add(exchange));
  const rank = (name: string) => (name.toUpperCase().startsWith(query) ? 0 : 1);
  return [...exchanges]
    .filter(([name]) => name.toUpperCase().includes(query))
    .map(([name, on]) => ({ name, volumeUsd: turnover.get(name) ?? null, exchanges: on.size }))
    .sort((a, b) => rank(a.name) - rank(b.name) || (b.volumeUsd ?? -1) - (a.volumeUsd ?? -1))
    .slice(0, MAX_OPTIONS)
    .map(({ name, volumeUsd, exchanges: count }) => ({
      value: name,
      note: [turnoverNote(volumeUsd), `${count} exch.`].filter(Boolean).join(' · '),
    }));
}

/** So that the text of a failed check fits the screen: every ticker that cannot start adds an error. */
const MAX_ERRORS = 5;

/** What failed in the last check of the coins, null when nothing did. */
export function checkTexts({ checkedTs, errors }: CoinsView): string | null {
  if (!errors.length) return null;
  const since = checkedTs === null ? 'the start of the service' : dayTime(checkedTs);
  const named = errors.slice(0, MAX_ERRORS);
  if (errors.length > MAX_ERRORS) named.push(`and ${errors.length - MAX_ERRORS} more`);
  return `No complete check of the coins since ${since}: ${named.join('; ')}`;
}

/** What the coin list says when it offers nothing. `coins` is undefined until the service tells them. */
export function noCoinText(markets: Market[], coins: CoinsView['coins'] | undefined) {
  if (!coins) return 'Loading…';
  return markets.length ? 'No such coin' : 'Nothing is recorded yet';
}

/**
 * The markets the live status names, as one value that changes only when they do; empty when it names none. Null before
 * the first message of the stream: then nothing is known.
 */
export const liveIdsOf = ({
  isReported,
  status,
}: {
  isReported: boolean;
  status: { market: number }[];
}) =>
  isReported
    ? status
        .map(({ market }) => market)
        .sort((a, b) => a - b)
        .join()
    : null;

/** Why no window has data of the coin. Nobody starts a recording on the screen, so this asks for none. */
export function absenceOfCoin(markets: Market[], base: string, hasColumns: boolean) {
  if (!hasColumns) return 'Every exchange is hidden. Tick one in the filters.';
  if (!base) return 'Choose a coin in the filters';
  const isRecorded = markets.some((market) => market.base === base);
  return isRecorded
    ? `${base} is not recorded on the exchanges shown`
    : 'This coin is not recorded';
}

/** Recorded tickers of the coin on an exchange. */
export const recordedOf = (markets: Market[], exchange: string, base: string) =>
  markets.filter((market) => market.exchange === exchange && market.base === base);

/** The ticker a column shows: the chosen one if it is still recorded, else the first recorded. */
export function marketOf(
  markets: Market[],
  exchange: string,
  base: string,
  chosen: number | undefined,
) {
  const recorded = recordedOf(markets, exchange, base);
  return recorded.find((market) => market.id === chosen) ?? recorded[0];
}

/**
 * Connected exchanges, in the service's order. Exchanges that are not connected but have recorded tickers are added after
 * them, so that their state stays visible.
 */
export const exchangesOf = (exchanges: string[], markets: Market[]) => [
  ...new Set([...exchanges, ...markets.map(({ exchange }) => exchange)]),
];
