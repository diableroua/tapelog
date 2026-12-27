interface Limit {
  /** The limit in words that stay the same at every attempt while it holds: it is logged once for as long. */
  limit: string;
  /** When the exchange should have the trades, undefined when it never will. */
  availableTs?: number;
}

/**
 * Thrown by `loadHole` when the exchange does not offer the trades by its own rules, which is expected, so that it
 * is not logged as a failure. The service then never tries the hole again, so a wrong or late answer that the next
 * attempt may mend is an ordinary error. The log has the `limit`, the interface shows only the gap.
 */
export class HistoryLimit extends Error {
  readonly limit: string;

  readonly availableTs: number | undefined;

  constructor(message: string, { limit, availableTs }: Limit) {
    super(message);
    this.limit = limit;
    this.availableTs = availableTs;
  }
}
