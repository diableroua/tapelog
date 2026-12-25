/** Keeps the first case of each group overlapping in time. */
export function dropOverlaps<T extends { entryTs: number; exitTs: number }>(sorted: T[]): T[] {
  let busyUntil = -Infinity;
  return sorted.filter((o) => {
    if (o.entryTs < busyUntil) return false;
    busyUntil = o.exitTs;
    return true;
  });
}
