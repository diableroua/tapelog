/** The row of the highlighted option, whatever place new data gives it; the first one when it is not in the list. */
export const highlightedIndex = (options: { value: string }[], highlighted: string | null) =>
  Math.max(
    0,
    options.findIndex(({ value }) => value === highlighted),
  );
