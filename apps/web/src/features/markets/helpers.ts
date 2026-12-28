import type { CoinsView, Market, MarketType, Ticker } from '../../api';
import { dayTime, usd } from '../../lib';

const MAX_OPTIONS = 50;

/** The market type and coin the screen shows. */
export type Coin = Pick<Market, 'type' | 'base'>;

interface Searchable {
  name: string;
  volumeUsd: number | null;
  isRecorded: boolean;
}

/** Items containing the text: recorded ones first, then those starting with it, then by volume. */
function search<T extends Searchable>(items: T[], text: string): T[] {
  const query = text.trim().toUpperCase();
  const rank = ({ name, isRecorded }: T) => {
    if (isRecorded) return 0;
    return name.toUpperCase().startsWith(query) ? 1 : 2;
  };
  return items
    .filter(({ name }) => name.toUpperCase().includes(query))
    .sort((a, b) => rank(a) - rank(b) || (b.volumeUsd ?? 0) - (a.volumeUsd ?? 0))
    .slice(0, MAX_OPTIONS);
}

const noteOf = (isRecorded: boolean, volumeUsd: number | null, ...more: string[]) =>
  [isRecorded && 'recording', volumeUsd !== null && `${usd(volumeUsd)} / 24h`, ...more]
    .filter(Boolean)
    .join(' · ');

/**
 * Tickers containing the text: recorded ones first, then those starting with it, then by volume.
 * Recorded ones are offered even when the exchange does not list them or does not answer.
 */
export function findTickers(
  tickers: Pick<Ticker, 'symbol' | 'volumeUsd'>[],
  recorded: string[],
  text: string,
) {
  const listed = new Set(tickers.map(({ symbol }) => symbol));
  const items = [
    ...tickers.map(({ symbol, volumeUsd }) => ({ name: symbol, volumeUsd })),
    ...recorded
      .filter((symbol) => !listed.has(symbol))
      .map((symbol) => ({ name: symbol, volumeUsd: null })),
  ].map((item) => ({ ...item, isRecorded: recorded.includes(item.name) }));
  return search(items, text).map(({ name, volumeUsd, isRecorded }) => ({
    value: name,
    note: noteOf(isRecorded, volumeUsd),
  }));
}

type CoinOption = Searchable & { volumeUsd: number; exchanges: number };

/** Every coin listed by the venues of a type or recorded there. A venue that did not answer is undefined. */
export function unionOfBases(
  lists: (Pick<Ticker, 'base' | 'volumeUsd'>[] | undefined)[],
  recorded: string[],
) {
  const coins = new Map<string, CoinOption>();
  const coinOf = (name: string) => {
    const coin = coins.get(name) ?? {
      name,
      volumeUsd: 0,
      isRecorded: recorded.includes(name),
      exchanges: 0,
    };
    coins.set(name, coin);
    return coin;
  };
  for (const tickers of lists) {
    for (const base of new Set(tickers?.map((ticker) => ticker.base))) coinOf(base).exchanges++;
    for (const { base, volumeUsd } of tickers ?? []) coinOf(base).volumeUsd += volumeUsd;
  }
  for (const base of recorded) coinOf(base);
  return [...coins.values()];
}

/** Coins containing the text, in the order of findTickers. */
export const findCoins = (coins: CoinOption[], text: string) =>
  search(coins, text).map(({ name, volumeUsd, isRecorded, exchanges }) => ({
    value: name,
    note: noteOf(isRecorded, volumeUsd, `${exchanges} exch.`),
  }));

/** Whether the service starts and stops the tickers of a type by itself, so that the screen does not. */
export const isChosenByTurnover = (type: MarketType) => type === 'usdm';

/**
 * Recorded USD-M coins containing the text: those starting with it first, then by turnover on Binance, an unknown one
 * last.
 */
export function findRecordedCoins(markets: Market[], coins: CoinsView['coins'], text: string) {
  const query = text.trim().toUpperCase();
  const turnover = new Map(coins.map(({ base, volumeUsd }) => [base, volumeUsd]));
  const exchanges = new Map<string, Set<string>>();
  for (const { type, base, exchange } of markets) {
    if (isChosenByTurnover(type))
      exchanges.set(base, (exchanges.get(base) ?? new Set()).add(exchange));
  }
  const rank = (name: string) => (name.toUpperCase().startsWith(query) ? 0 : 1);
  return [...exchanges]
    .filter(([name]) => name.toUpperCase().includes(query))
    .map(([name, on]) => ({ name, volumeUsd: turnover.get(name) ?? null, exchanges: on.size }))
    .sort((a, b) => rank(a.name) - rank(b.name) || (b.volumeUsd ?? -1) - (a.volumeUsd ?? -1))
    .slice(0, MAX_OPTIONS)
    .map(({ name, volumeUsd, exchanges: count }) => ({
      value: name,
      note: noteOf(false, volumeUsd, `${count} exch.`),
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

/** What the USD-M coin list says when it offers nothing. `coins` is undefined until the service tells them. */
export function noCoinText(markets: Market[], coins: CoinsView['coins'] | undefined) {
  if (!coins) return 'Loading…';
  const isRecording = markets.some(({ type }) => isChosenByTurnover(type));
  return isRecording ? 'No such coin' : 'Nothing is recorded yet';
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

/** Why no window has data of a USD-M coin. Nobody starts a recording there, so this asks for none. */
export function absenceOfCoin(markets: Market[], { type, base }: Coin) {
  if (!base) return 'Choose a coin in the filters';
  const isRecorded = markets.some((market) => market.type === type && market.base === base);
  return isRecorded
    ? `${base} is not recorded on the exchanges shown`
    : 'This coin is not recorded';
}

/** Marks a column whose exchange counts the coin in another unit than Binance, null for one that does not. */
export function unitNote(scale: number) {
  if (scale === 1) return null;
  const text = `×${scale}`;
  return { text, hint: `Prices are converted to the unit of Binance: ${text}` };
}

/** The ticker of the coin that trades most on a venue: the one offered for recording. */
export const defaultTicker = (tickers: Ticker[], base: string): Ticker | undefined =>
  tickers
    .filter((ticker) => ticker.base === base)
    .reduce<Ticker | undefined>(
      (best, ticker) => (best && best.volumeUsd >= ticker.volumeUsd ? best : ticker),
      undefined,
    );

/** Recorded tickers of the coin on an exchange. */
export const recordedOf = (markets: Market[], exchange: string, { type, base }: Coin) =>
  markets.filter(
    (market) => market.exchange === exchange && market.type === type && market.base === base,
  );

/** The ticker a column shows: the chosen one if it is still recorded, else the first recorded. */
export function marketOf(
  markets: Market[],
  exchange: string,
  coin: Coin,
  chosen: number | undefined,
) {
  const recorded = recordedOf(markets, exchange, coin);
  return recorded.find((market) => market.id === chosen) ?? recorded[0];
}

/**
 * Exchanges offering the type, in the service's order. Exchanges that are not connected
 * but have recorded tickers of the type are added after them, so that their state stays visible.
 */
export function exchangesOf(
  venues: { exchange: string; type: MarketType }[],
  markets: Market[],
  type: MarketType,
) {
  const names = venues.filter((venue) => venue.type === type).map((venue) => venue.exchange);
  const stored = markets.filter((market) => market.type === type).map((market) => market.exchange);
  return [...new Set([...names, ...stored])];
}

/** What is asked before a recording is stopped, and the hint of its button. */
export const stopTexts = (symbol: string, exchange: string) => ({
  question: `Stop recording ${symbol} on ${exchange}? Stored data is deleted as it gets older than 7 days, marks stay.`,
  hint: `Stop recording ${symbol}. Stored data is deleted as it gets older than 7 days, marks stay`,
});
