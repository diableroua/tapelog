const STORAGE_KEY = 'tapelog.filters';

/** The saved filters, null without any and when the browser does not let this page store anything. */
export function readFilters(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/** When the browser's storage is blocked or full, the filters work all the same, until the page is closed. */
export function saveFilters(filters: object) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(filters));
  } catch {
    // Nothing to do about it here, and nothing else depends on it.
  }
}
