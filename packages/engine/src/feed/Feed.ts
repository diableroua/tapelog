import type { Interval, Market, SeriesRow, Status } from '@tapelog/contracts';
import { DAY, DEFAULTS, HOUR, MINUTE, SECOND, dayStart, type Trade } from '@tapelog/core';
import { HistoryLimit, type Exchange, type TradePoint } from '@tapelog/exchanges';
import { gapsOf, type Segment, type Storage } from '../storage/index.ts';
import { HistoryLoader, type HoleFailure } from './HistoryLoader.ts';
import { Ingest } from './Ingest.ts';
import { SHORT_RETRY_MS, isShortHole, type FoundHole } from './findHole.ts';
import { RANK_WINDOW_MS, hasFullWindow, rankerAt } from './MarketRanker.ts';
import { nextTurn } from './nextTurn.ts';
import { rankPending } from './rankPending.ts';
import { SETTLE_LOOKBACK_MS, settle } from './settle.ts';

/**
 * A short hole is filled until 24 h after it are stored, and its series need the 24 h before it.
 * The hour covers the time since the last pruning.
 */
const RANK_KEEP_MS = SHORT_RETRY_MS + DEFAULTS.shortHoleMs + RANK_WINDOW_MS + HOUR;
/** 7 days for the interface and one day before them to rank series. */
const HISTORY_DAYS = 8;
const RETRY_MS = 30_000;
/** The delay doubles with every failure up to this one: the exchange may never give the trades. */
const MAX_RETRY_MS = 30 * MINUTE;
/** How long loading has to fail before ranking starts without the missing trades. */
const GIVE_UP_MS = HOUR;
/** The hour may have passed in sleep, so it has to fail this many times too. */
const GIVE_UP_FAILURES = 5;
/** Failed attempts after which ranking goes on across a short hole: at 0, 30 and 90 s, so about 1.5 min. */
const SHORT_HOLE_FAILURES = 3;
/** Errors logged in full, remembered up to this many: one repeated later is logged as one line. */
const LOGGED_KEEP = 100;
/** How long a cut is remembered by trade time: connectors report trades missed in the last 2 min. */
const CUT_KEEP_MS = 2 * MINUTE;

interface Options {
  storage: Storage;
  market: Market;
  exchange: Exchange;
}

/**
 * All gaps up to now, see Status.gaps: time before the first stored trade is missing too. One entry per hole that
 * was never filled, so the list grows slowly over months; the interface needs all of it for custom periods.
 */
export function statusGaps(segments: Segment[], offline: Interval[]) {
  const now = Date.now();
  return gapsOf(segments, 0, now, offline, now);
}

const LOAD_FAILED = 'Cannot load history';

/** What the interface shows of an error. */
const messageOf = (what: string, error: unknown) =>
  `${what}: ${error instanceof Error ? error.message : String(error)}`;

/** The code or message of an error's cause, when it says more than the error itself. */
function reasonOf(error: unknown): string | undefined {
  const cause: unknown = error instanceof Error ? error.cause : undefined;
  if (typeof cause !== 'object' || cause === null)
    return cause === undefined ? undefined : String(cause);
  const { code, message } = cause as { code?: unknown; message?: unknown };
  const reason = code ?? message;
  if (reason === undefined || (error instanceof Error && reason === error.message))
    return undefined;
  return String(reason);
}

/**
 * What is said once about a hole the exchange has no trades for, and what happens next. Every hole is tried until 24 h
 * after it are stored, the last times up to 30 min apart.
 */
function limitLine({ limit, availableTs }: HistoryLimit, { right }: FoundHole): string {
  const line = `History is incomplete: ${limit}`;
  if (availableTs === undefined) return `${line}; the gap stays`;
  return right.fromTs + SHORT_RETRY_MS >= availableTs + MAX_RETRY_MS
    ? `${line}; the gap is filled then`
    : `${line}; the gap may stay, as it is tried only until 24 h after it are stored`;
}

/** A short or late hole that failed with an error of the exchange shows as a gap. A failure to store never does. */
const isQuiet = ({ hole, isSaving }: HoleFailure) => (hole.isShort || hole.isLate) && !isSaving;
/** A failure counts against its hole only when nothing of it was stored and storing did not fail. */
const isCounted = ({ hasSaved, isSaving }: HoleFailure) => !hasSaved && !isSaving;
/** Counted failures of one hole, and when the first of them was. */
interface Attempts {
  failures: number;
  sinceTs: number;
}

/** Whether both trades lie inside the segment, `after` not at its end and `before` not at its start. */
const holds = ({ firstId, lastId, fromTs, toTs }: Segment, after: TradePoint, before: TradePoint) =>
  fromTs <= after.ts && before.ts <= toTs && firstId !== before.id && lastId !== after.id;

/**
 * Data of one market. Live trades are saved at once, without ranks while the 24 h before them are incomplete.
 * Meanwhile the loader fills holes behind them, and then the waiting series get their ranks.
 * A hole that cannot be filled becomes permanent when 24 h after it are stored, see #canPass and findHole.
 * Ranking waits for a short hole only for a few attempts, but it is still tried again until then.
 */
export class Feed {
  readonly market: Market;

  /** The last stored trade. A first trade that is next to it continues its segment. */
  readonly after: TradePoint | undefined;

  #isConnected = false;

  /**
   * Spans without a connection since the last stored trade, by the clock: after it, only these are known to be
   * missing, and a quiet market is not. The first starts at the last stored trade, as nothing was recording before.
   */
  #offline: Interval[] = [];

  /** Start of the span without a connection going on now. */
  #offlineSince: number | undefined;

  /** When the newest pushed trade was received, by the clock. */
  #receivedAt = -Infinity;

  /** Changes of the connection, so that an attempt to load knows whether it broke meanwhile. */
  #connectionChanges = 0;

  #storage: Storage;

  #loader: HistoryLoader;

  #live: Ingest;

  #last: Trade | undefined;

  #closing = new AbortController();

  /** True when holes are filled or given up, and all series are ranked and settled. */
  #isReady = false;

  #isFilling = false;

  #isRanking = false;

  #isSettling = false;

  /** Series of loaded history and of the joins are settled. */
  #isSettled = false;

  /** Each hole by the first trade after it: failures are counted only while connected through an attempt. */
  #attempts = new Map<Segment['firstId'], Attempts>();

  /** Holes cut by this feed, by the first trade after them: late at once, they hold ranking for 3 failures. */
  #cutHoles = new Set<Segment['firstId']>();

  #retryAt = 0;

  /** Changes when a new hole appears, so that an attempt does not delay the try of a hole it did not know. */
  #holesMade = 0;

  /** Failed passes for reasons outside the holes, such as ranking: they slow attempts down too. */
  #passErrors = 0;

  /** What happened after series is known up to here. */
  #settledTs: number | undefined;

  #prunedTs = 0;

  #saveError: string | null = null;

  #loadError: string | null = null;

  #rankError: string | null = null;

  /** Missing trades that could not be marked stay inside stored data: shown until a restart. */
  #cutError: string | null = null;

  /**
   * Times of the trades after recent cuts, by id: a hole loads everything before such a trade, so it is cut once.
   * Connectors promise to report a run of missed trades once; this repeats that promise on purpose, because a
   * second cut would load the hole's trades again and double their volume.
   */
  #cutBefore = new Map<Trade['id'], number>();

  /** Messages of the errors logged in full, as a known one that an exchange gives at every attempt. */
  #logged = new Set<string>();

  /** The limit of the exchange last met by each hole still to fill, by the first trade after it. */
  #limits = new Map<Segment['firstId'], string>();

  /** Stored segments for the status: read again when they change other than by live trades extending the last. */
  #segments: Segment[] = [];

  constructor({ storage, market, exchange }: Options) {
    this.market = market;
    this.#storage = storage;
    const onWritten = () => this.#afterWrite();
    const onSegments = () => this.#readSegments();
    const { signal } = this.#closing;
    this.#loader = new HistoryLoader({ storage, market, exchange, signal, onWritten, onSegments });
    const stored = storage.segments.list(market.id).at(-1);
    this.after = stored && { id: stored.lastId, ts: stored.toTs };
    this.#offlineSince = stored?.toTs;
    this.#live = this.#startLive(stored);
  }

  /** In the log: several markets can have the same symbol. */
  get #name() {
    const { exchange, type, symbol } = this.market;
    return `${exchange} ${type} ${symbol}`;
  }

  get isConnected() {
    return this.#isConnected;
  }

  /** Errors while disconnected say nothing about a hole: an attempt the connection broke in is not counted. */
  set isConnected(isConnected: boolean) {
    if (isConnected === this.#isConnected) return;
    this.#isConnected = isConnected;
    this.#connectionChanges++;
    const now = Date.now();
    if (!isConnected) this.#offlineSince = now;
    else if (this.#offlineSince !== undefined)
      this.#offline.push({ fromTs: this.#offlineSince, toTs: now });
    if (isConnected) this.#offlineSince = undefined;
  }

  /** isNext is false when trades before this one may be missing. */
  push(trade: Trade, isNext: boolean) {
    if (!isNext) {
      this.#save(() => this.#live.commit(true));
      this.#live = this.#startLive();
    }
    this.#last = trade;
    this.#receivedAt = Date.now();
    this.#live.push(trade);
  }

  /**
   * Trades between two passed ones turned out to be missing: the live segment is cut between them, so that they are
   * loaded as a hole. When the two are not both inside it, as after a failed save, nothing is cut: if a hole lies
   * between them it is loaded anyway, otherwise the missing trades stay unmarked, which is logged. So a late trade
   * whose neighbours lie outside the live segment stays only logged.
   * A cut that is not a short hole restarts the live series as a reconnection does, so that the ranker that went
   * across it is dropped and ranking after the hole starts over.
   */
  cut(after: TradePoint, before: TradePoint) {
    for (const [id, ts] of this.#cutBefore)
      if (ts < before.ts - CUT_KEEP_MS) this.#cutBefore.delete(id);
    if (this.#cutBefore.has(before.id)) {
      console.error(this.#name, `Trades before ${before.id} were cut already: not cut again`);
      return;
    }
    const live = this.#live;
    if (!this.#save(() => live.commit())) return;
    let segments: Segment[];
    try {
      const segment = this.#storage.segments.list(this.market.id).at(-1);
      if (!segment || segment.id !== live.segmentId || !holds(segment, after, before)) {
        console.error(
          this.#name,
          `Missing trades before ${before.id} are not in the live data: not cut`,
        );
        return;
      }
      live.segmentId = this.#storage.segments.split(this.market.id, segment, after, before);
      segments = this.#storage.segments.list(this.market.id);
      this.#segments = segments;
    } catch (error) {
      this.#cutError = this.#report(`Cannot mark missing trades before ${before.id}`, error);
      return;
    }
    this.#cutBefore.set(before.id, before.ts);
    this.#attempts.delete(before.id);
    this.#cutHoles.add(before.id);
    if (!live.ranker || isShortHole(segments, segments.length - 1)) {
      this.#newHole();
      return;
    }
    const stored = this.#save(() => {
      live.commit(true);
      return this.#storage.segments.list(this.market.id).at(-1);
    });
    if (stored) this.#live = this.#startLive(stored);
  }

  /** Saves live data and returns new and changed series. */
  flush(): SeriesRow[] {
    const now = this.#last?.ts;
    if (now === undefined) return [];
    const rows = this.#save(() => {
      const added = this.#live.commit();
      this.#prune(now);
      // Counted from the last time, not from now: a quiet ticker can be silent for longer than the lookback.
      const changed = settle(
        this.#storage,
        this.market.id,
        (this.#settledTs ?? now) - SETTLE_LOOKBACK_MS,
        now,
      );
      this.#settledTs = now;
      return [...added, ...changed];
    });
    if (rows) this.#noteSaved();
    if (
      rows &&
      !this.#isReady &&
      !this.#isFilling &&
      !this.#closing.signal.aborted &&
      Date.now() >= this.#retryAt
    ) {
      void this.#fillHistory(dayStart(now) - HISTORY_DAYS * DAY);
    }
    return rows ?? [];
  }

  /**
   * Saves the rest and stops loading history. The feed cannot be used after this.
   * Open series end here: a feed that continues the segment cannot continue them.
   */
  close() {
    this.#closing.abort();
    this.#save(() => this.#live.commit(true));
    this.flush();
  }

  status(): Status {
    return {
      market: this.market.id,
      connected: this.isConnected,
      lastTs: this.#last?.ts ?? null,
      price: this.#last?.price ?? null,
      loadingTs:
        this.#loader.loadingTs ??
        (this.#isRanking || this.#isSettling ? (this.#last?.ts ?? null) : null),
      error: this.#saveError ?? this.#loadError ?? this.#rankError ?? this.#cutError,
      gaps: statusGaps(this.#segments, this.offline()),
    };
  }

  /** Old data was deleted: the stored segments begin later. */
  noteCut() {
    this.#readSegments();
  }

  /** Spans without a connection since the last stored trade, up to now. */
  offline(): Interval[] {
    const now =
      this.#offlineSince === undefined ? [] : [{ fromTs: this.#offlineSince, toTs: Date.now() }];
    return [...this.#offline, ...now];
  }

  /** Live trades are saved: they extend the last segment, or start one that has to be read. */
  #noteSaved() {
    const last = this.#segments.at(-1);
    const { segmentId } = this.#live;
    if (segmentId === undefined || !this.#last) return;
    if (last?.id !== segmentId) {
      this.#readSegments();
      return;
    }
    if (this.#last.ts > last.toTs) this.#dropOffline();
    Object.assign(last, { lastId: this.#last.id, toTs: this.#last.ts });
  }

  /**
   * A later stored trade ends the spans without a connection before it was received: from then on the holes between
   * segments tell what is missing. A span after it stays, as when a trade received before a short reconnection is
   * saved only after it.
   */
  #dropOffline() {
    this.#offline = this.#offline.filter(({ toTs }) => toTs > this.#receivedAt);
  }

  /** Reads the segments again. */
  #readSegments() {
    const lastTs = this.#segments.at(-1)?.toTs ?? -Infinity;
    try {
      this.#segments = this.#storage.segments.list(this.market.id);
    } catch (error) {
      this.#report('Cannot read stored segments', error); // the status shows the last list read
    }
    if ((this.#segments.at(-1)?.toTs ?? -Infinity) > lastTs) this.#dropOffline();
  }

  /** Trades after a possible loss, or trades that continue the stored segment. */
  #startLive(stored?: Segment) {
    this.#newHole();
    this.#readSegments();
    if (!stored) return new Ingest({ storage: this.#storage, market: this.market });
    const fromTs = stored.fromTs - (stored.fromTs % SECOND);
    const priceBefore = this.#storage.bars.lastClose(this.market.id, fromTs, stored.toTs);
    return new Ingest({
      storage: this.#storage,
      market: this.market,
      segmentId: stored.id,
      priceBefore,
    });
  }

  /** A new hole is tried at once. */
  #newHole() {
    this.#isReady = false;
    this.#retryAt = 0;
    this.#holesMade++;
  }

  /** When saving fails, the unsaved trades become a hole that is filled later like any other. */
  #save<T>(work: () => T): T | undefined {
    try {
      const result = work();
      this.#saveError = null;
      return result;
    } catch (error) {
      this.#saveError = this.#report('Cannot save data', error);
      this.#live = this.#startLive();
      return undefined;
    }
  }

  async #fillHistory(startTs: number) {
    this.#isFilling = true;
    this.#loadError = null;
    const wasConnected = this.isConnected;
    const changes = this.#connectionChanges;
    const holesMade = this.#holesMade;
    let step = 'Cannot read stored data';
    let hasFailed = false;
    let failures: HoleFailure[] = [];
    try {
      failures = await this.#loader.fillHoles(startTs, (hole) => this.#isWaitedFor(hole));
      if (this.#closing.signal.aborted) return;
      step = 'Cannot rank history';
      this.#count(
        startTs,
        failures,
        wasConnected && this.isConnected && changes === this.#connectionChanges,
      );
      // Holes that fail to be stored, as on a full disk, slow attempts down like other errors.
      hasFailed = failures.some(({ isSaving }) => isSaving);
      if (hasFailed) this.#slowDown();
      const live = this.#live;
      if (!live.ranker) {
        // After an interruption the hole is not known until something after it is saved. The next flush does that.
        const last = this.#storage.segments.list(this.market.id).at(-1);
        if (last?.id !== live.segmentId) return;
        if (
          this.#loader
            .holes(startTs)
            .some((hole) => this.#isWaitedFor(hole) && !this.#canPass(hole))
        ) {
          await this.#settleHistory(); // later holes may be filled
          return;
        }
        this.#isRanking = true;
        if (!(await this.#startRanking(live))) return;
        this.#isSettled = false;
      }
      if (!this.#isSettled) await this.#settleHistory();
      if (live !== this.#live || this.#loader.findHole(startTs)) return; // a short hole is tried again later
      this.#loadError = null; // what failed is filled or permanent now
      this.#isReady = true;
      this.#attempts.clear();
      this.#cutHoles.clear();
    } catch (error) {
      if (this.#closing.signal.aborted) return;
      this.#loadError = this.#report(step, error);
      if (!hasFailed) this.#slowDown(); // once in an attempt
      hasFailed = true;
    } finally {
      if (!hasFailed) this.#passErrors = 0;
      if (holesMade !== this.#holesMade && this.#hasUntried(startTs, failures)) this.#retryAt = 0;
      this.#readSegments(); // holes were joined or started from the start of the history
      this.#isFilling = false;
      this.#isRanking = false;
    }
  }

  /** Errors that are not the fault of a hole: counted for none, they slow attempts down without hurrying them. */
  #slowDown() {
    const delay = Math.min(MAX_RETRY_MS, RETRY_MS * 2 ** this.#passErrors++);
    this.#retryAt = Math.max(this.#retryAt, Date.now() + delay);
  }

  /**
   * Whether a hole made during an attempt was not tried in it: it is tried at once. The hole before trades not saved
   * yet is not stored, but it is new.
   */
  #hasUntried(startTs: number, failures: HoleFailure[]): boolean {
    if (this.#live.segmentId === undefined) return true;
    const tried = new Set(failures.map(({ hole }) => hole.right.firstId));
    try {
      return this.#loader.holes(startTs).some(({ right }) => !tried.has(right.firstId));
    } catch {
      return false; // reading failed: the attempt planned already stays
    }
  }

  /**
   * Counts the failures of the holes tried, when the connection lasted through the attempt, and plans the next one.
   * Every hole still to fill is tried at each attempt. The attempts follow the hole that series wait for with the
   * fewest failures: 30 s after its first, doubling up to 30 min. Without such a hole, the one with the fewest.
   */
  #count(startTs: number, failures: HoleFailure[], isConnected: boolean) {
    const holes = this.#loader.holes(startTs);
    const ids = new Set(holes.map((hole) => hole.right.firstId));
    for (const id of this.#attempts.keys()) if (!ids.has(id)) this.#attempts.delete(id);
    for (const id of this.#limits.keys()) if (!ids.has(id)) this.#limits.delete(id);
    for (const id of this.#cutHoles) if (!ids.has(id)) this.#cutHoles.delete(id);
    if (!failures.length) return;
    for (const failure of failures) {
      const id = failure.hole.right.firstId;
      if (!isConnected || !isCounted(failure) || !ids.has(id)) continue;
      const attempts = this.#attempts.get(id) ?? { failures: 0, sinceTs: Date.now() };
      this.#attempts.set(id, { ...attempts, failures: attempts.failures + 1 });
    }
    // A short hole that is tried again is not an error: it shows as a gap.
    const shown = failures.find((failure) => !isQuiet(failure));
    if (shown) this.#loadError = messageOf(LOAD_FAILED, shown.error);
    this.#logLimits(failures);
    const unexpected = failures.filter(({ error }) => !(error instanceof HistoryLimit));
    const logged = unexpected.find((failure) => !isQuiet(failure)) ?? unexpected[0];
    if (logged) this.#report(LOAD_FAILED, logged.error);
    const waiting = holes.filter((hole) => this.#isWaitedFor(hole) && !this.#canPass(hole));
    const counts = (waiting.length ? waiting : holes).map(
      ({ right }) => this.#attempts.get(right.firstId)?.failures,
    );
    const doublings = Math.max(0, Math.min(...counts.map((count = 0) => count)) - 1);
    this.#retryAt = Date.now() + Math.min(MAX_RETRY_MS, RETRY_MS * 2 ** doublings);
  }

  /**
   * Whether series wait for the hole: any hole that is not late yet, and one this feed cut while its first 3
   * attempts have not failed. A late hole that ranking passed already, or one known only after a restart, is not.
   */
  #isWaitedFor({ right, isLate }: FoundHole): boolean {
    if (!isLate) return true;
    const failures = this.#attempts.get(right.firstId)?.failures ?? 0;
    return this.#cutHoles.has(right.firstId) && failures < SHORT_HOLE_FAILURES;
  }

  /**
   * Whether ranking may go on across a hole that series wait for: a short or late one after 3 counted failures, a
   * long one when given up. Ranking makes a long hole before it permanent. One error is not enough for that, even
   * when 24 h after the hole are stored already, and errors without a connection say nothing about the hole.
   */
  #canPass({ right, isShort, isLate }: FoundHole): boolean {
    const attempts = this.#attempts.get(right.firstId);
    if (!attempts || !this.isConnected) return false;
    if (isShort || isLate) return attempts.failures >= SHORT_HOLE_FAILURES;
    return (
      attempts.failures >= GIVE_UP_FAILURES &&
      Date.now() - attempts.sinceTs >= GIVE_UP_MS &&
      hasFullWindow(this.#storage, this.market.id, this.#storage.segments.list(this.market.id))
    );
  }

  /**
   * After trades of a hole are stored. The live ranker has to count the series of a hole filled late, as one built
   * after a restart would.
   */
  #afterWrite() {
    this.#isSettled = false;
    this.#readSegments();
    const live = this.#live;
    // No pause from the save to the switch: a live series in between would be missing from the new ranker.
    if (!live.ranker || !this.#save(() => live.commit())) return;
    try {
      const { id } = this.market;
      const segments = this.#storage.segments.list(id);
      const ts = (this.#storage.ranks.lastRankedTs(id) ?? 0) + 1;
      live.ranker = rankerAt(this.#storage, id, segments, segments.length - 1, ts);
    } catch (error) {
      // Live series wait for ranks again, and the next steps rank them from what is stored.
      live.ranker = undefined;
      this.#isReady = false;
      this.#rankError = this.#report('Cannot read stored ranks', error);
    }
  }

  /** Returns false when the stream was interrupted, a hole was cut or saving failed meanwhile: the next flush starts over. */
  async #startRanking(live: Ingest): Promise<boolean> {
    const ranking = rankPending(this.#storage, this.market.id);
    // A cut adds a hole that series may have to wait for.
    const holesMade = this.#holesMade;
    for (;;) {
      if (live !== this.#live || holesMade !== this.#holesMade || this.#closing.signal.aborted)
        return false;
      // No pause from here to the switch: a live series in between would stay without ranks.
      if (!this.#save(() => live.commit())) return false;
      const step = ranking.next();
      if (step.done) {
        live.ranker = step.value;
        this.#rankError = null;
        return true;
      }
      await nextTurn();
    }
  }

  /** Series near the joins get their later prices from another segment, and new labels need a check for reversal. */
  async #settleHistory() {
    this.#isSettling = true;
    try {
      const startTs = this.#storage.series.firstUnsettledTs(this.market.id) ?? Infinity;
      for (let fromTs = startTs; fromTs < this.#last!.ts; fromTs += HOUR) {
        if (this.#closing.signal.aborted) return;
        const now = this.#last!.ts;
        settle(this.#storage, this.market.id, fromTs, now, Math.min(fromTs + HOUR, now));
        await nextTurn();
      }
      this.#isSettled = true;
    } finally {
      this.#isSettling = false;
    }
  }

  #prune(now: number) {
    if (!this.#live.ranker || now - this.#prunedTs < HOUR) return;
    this.#storage.ranks.deleteBefore(this.market.id, now - RANK_KEEP_MS);
    this.#prunedTs = now;
  }

  /** One line for each limit of the exchange, and again only after no hole still to fill had it. */
  #logLimits(failures: HoleFailure[]) {
    for (const { hole, error } of failures) {
      if (!(error instanceof HistoryLimit)) continue;
      const line = limitLine(error, hole);
      if (![...this.#limits.values()].includes(line)) console.error(this.#name, line);
      this.#limits.set(hole.right.firstId, line);
    }
  }

  /**
   * Logs an error in full the first time, and as one line when the same one repeats. Its cause is part of it:
   * `fetch failed` hides whether the name was not found or the connection was reset.
   */
  #report(what: string, error: unknown): string {
    const message = messageOf(what, error);
    const reason = reasonOf(error);
    const line = reason === undefined ? message : `${message} (${reason})`;
    if (this.#logged.has(line)) {
      console.error(this.#name, line);
      return message;
    }
    if (this.#logged.size >= LOGGED_KEEP) this.#logged.clear();
    this.#logged.add(line);
    console.error(this.#name, what, error);
    return message;
  }
}
