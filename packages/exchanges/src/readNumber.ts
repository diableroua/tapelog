/** A number that an exchange gives as text. Null when it is missing, empty or no number: that is never zero. */
export function readNumber(text: string | null | undefined): number | null {
  const value = text ? Number(text) : NaN;
  return Number.isFinite(value) ? value : null;
}

/** As readNumber, for what cannot be zero: a price is given as 0 before the first trade. */
export function readPositive(text: string | null | undefined): number | null {
  const value = readNumber(text);
  return value !== null && value > 0 ? value : null;
}
