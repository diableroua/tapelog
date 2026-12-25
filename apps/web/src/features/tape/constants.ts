export const MAX_ROWS = 300;
/** Labels exist only from this size percentile. */
export const LARGE_RANK = 99;
/** Fields a narrow tape leaves out, by the width at which it does: see TapeTable.module.css. */
export const DROP = {
  efficiency: 'narrow',
  /** 10 s, 1 min and 5 min. */
  retention: ['narrow', 'narrowest', undefined],
} as const;
