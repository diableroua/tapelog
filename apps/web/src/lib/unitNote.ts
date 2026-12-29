/** Marks a ticker whose exchange counts the coin in another unit than Binance, null for one that does not. */
export function unitNote(scale: number) {
  if (scale === 1) return null;
  const text = `×${scale}`;
  return { text, hint: `Prices are converted to the unit of Binance: ${text}` };
}
