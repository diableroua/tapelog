/** A promise around the global timer, so that tests can skip the waiting with fake timers. */
export const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/** Runs until it succeeds, at most `attempts` times, waiting 2, 4, 8... s in between. Throws the last error. */
export async function retry<T>(attempts: number, run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (attempt >= attempts) throw error;
      await sleep(1000 * 2 ** attempt);
    }
  }
}
