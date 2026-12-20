/** Index of the price bucket. The small shift keeps prices on an edge from falling below it. */
export const levelOf = (price: number, step: number) => Math.floor(price / step + 1e-9);
