import { useEffect, useRef, useState } from 'preact/hooks';

/** A load that fails is tried again after this, also when the data is not polled. */
const RETRY_MS = 5000;

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

interface State<T> {
  key: string;
  data?: T;
  error?: string;
}

/**
 * Repeats a request every `everyMs`, or loads once when it is null. A new key starts over and aborts the request of
 * the old one; a failure keeps the last data. While the tab is hidden nothing is asked: the due request runs when it
 * is shown again.
 */
export function usePolling<T>(
  load: (signal: AbortSignal) => Promise<T>,
  everyMs: number | null,
  key: string,
): Omit<State<T>, 'key'> {
  const [state, setState] = useState<State<T>>({ key });
  const latestLoad = useRef(load);
  latestLoad.current = load;

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let isDue = false;

    const whenShown = (work: () => Promise<void>) => {
      if (document.hidden) isDue = true;
      else void work();
    };
    const run = async () => {
      let delay = everyMs;
      try {
        const data = await latestLoad.current(controller.signal);
        if (controller.signal.aborted) return;
        setState({ key, data });
      } catch (error) {
        if (controller.signal.aborted) return;
        setState((old) => ({ ...(old.key === key ? old : { key }), error: messageOf(error) }));
        delay ??= RETRY_MS;
      }
      if (delay !== null) timer = setTimeout(() => whenShown(run), delay);
    };
    const resume = () => {
      if (document.hidden || !isDue) return;
      isDue = false;
      void run();
    };

    document.addEventListener('visibilitychange', resume);
    whenShown(run);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [key, everyMs]);

  return state.key === key ? state : {};
}
