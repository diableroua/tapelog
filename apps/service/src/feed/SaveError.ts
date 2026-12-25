/** Stored data could not be saved: unlike a short hole the exchange cannot fill, this is an error. */
export class SaveError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
  }
}
