export interface Mark {
  id: number;
  market: number;
  ts: number;
  price: number;
  direction: 1 | -1;
  /** Move in the expected direction after 5, 15 and 60 min, bps before costs. */
  moves: (number | null)[];
}

/** Results of marks after one horizon, only of those with a known move. With none, mean and share are unknown. */
export interface MarkStats {
  /** Mean move in the expected direction after fees, bps. */
  mean: number | null;
  /** Share of marks above zero after fees, 0 to 1. */
  correct: number | null;
  count: number;
}

/** Statistics are given after 5, 15 and 60 min, in the order of Mark.moves. */
export interface MarksView {
  /** Of one ticker, newest first. */
  marks: Mark[];
  /** Of this ticker. */
  own: MarkStats[];
  /** Of every ticker with marks, also of those no longer recorded. */
  all: MarkStats[];
}
