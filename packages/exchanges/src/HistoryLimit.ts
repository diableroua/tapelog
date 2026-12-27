interface Limit {
  /** The limit in words that stay the same at every attempt while it holds, for the log. */
  limit: string;
}

/**
 * Thrown by `loadHole` when the exchange does not offer the trades by its own rules, which is expected, so that it
 * is not logged as a failure. The service then never tries the hole again, so a wrong or late answer that the next
 * attempt may mend is an ordinary error. The log has the `limit`, the interface shows only the gap.
 */
export class HistoryLimit extends Error {
  readonly limit: string;

  constructor(message: string, { limit }: Limit) {
    super(message);
    this.limit = limit;
  }
}
