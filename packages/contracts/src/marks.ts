export interface Mark {
  id: number;
  market: number;
  ts: number;
  price: number;
  direction: 1 | -1;
  /** Move in the expected direction after 5, 15 and 60 min, bps before costs. */
  moves: (number | null)[];
}
