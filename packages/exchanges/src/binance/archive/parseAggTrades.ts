import type { SequentialTrade } from '../../sequential/loadHole.ts';

const COMMA = 44;
const DOT = 46;
const NEWLINE = 10;
const LETTER_T = 116;
const CAPITAL_T = 84;
const ZERO = 48;
const isDigit = (byte: number | undefined) => byte !== undefined && byte >= ZERO && byte <= 57;

/** Rows: agg_trade_id,price,quantity,first_trade_id,last_trade_id,transact_time,is_buyer_maker. */
export function* parseAggTrades(csv: Uint8Array): Generator<SequentialTrade> {
  let at = isDigit(csv[0]) ? 0 : csv.indexOf(NEWLINE) + 1;
  const field = () => {
    let value = 0;
    let scale = 1;
    let fraction = false;
    for (; csv[at] !== COMMA; at++) {
      const byte = csv[at];
      if (byte === DOT) fraction = true;
      else if (isDigit(byte)) {
        value = value * 10 + byte! - ZERO;
        if (fraction) scale *= 10;
      } else throw new Error(`Unexpected character at ${at}`);
    }
    at++;
    return value / scale;
  };
  while (at < csv.length) {
    const id = field();
    const price = field();
    const qty = field();
    field();
    field();
    const ts = field();
    // The buyer was the maker, so the aggressor sold.
    const side = csv[at] === LETTER_T || csv[at] === CAPITAL_T ? -1 : 1;
    const end = csv.indexOf(NEWLINE, at);
    at = end < 0 ? csv.length : end + 1;
    yield { id, ts, price, qty, side };
  }
}
