/** Trade size in coins. Sizes of coin-settled futures come in contracts of a fixed dollar value. */
export const toCoins = (size: number, price: number, contractUsd: number | null) =>
  contractUsd === null ? size : (size * contractUsd) / price;
