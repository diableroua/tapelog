/** Windows that are always on the screen, unless the user closes them. */
export const WINDOWS = ['filters', 'levels', 'status', 'detail', 'marks'] as const;
export type FixedWindow = (typeof WINDOWS)[number];

/** Windows stacked on the right side of the default layout. */
export const SIDE: string[] = ['status', 'detail', 'marks'];

/** A tape window per exchange: the layout survives a change of coin. */
export const TAPE = 'tape:';

/** Saved this long after the last change. */
export const SAVE_MS = 500;
