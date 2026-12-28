import type { SeriesRow, Status } from '@tapelog/contracts';

export interface LiveState {
  online: boolean;
  /** Grows with every connection: updates may have been missed before it. */
  connections: number;
  /** False until the service has sent a status: before that an empty one tells nothing. */
  isReported: boolean;
  status: Status[];
}

/** undefined until the service reports the market. */
export const statusOf = ({ status }: LiveState, market: number) =>
  status.find((item) => item.market === market);

/** As long as browsers wait before they connect again by themselves. */
const REOPEN_MS = 3000;

type Listener = (state: LiveState, series: SeriesRow[]) => void;

/** One connection to the service shared by everything that shows live data. */
class LiveStream {
  state: LiveState = { online: false, connections: 0, isReported: false, status: [] };

  #listeners = new Set<Listener>();

  #source: EventSource | undefined;

  #reopening: ReturnType<typeof setTimeout> | undefined;

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    this.#source ??= this.#open();
    return () => {
      this.#listeners.delete(listener);
      if (this.#listeners.size) return;
      clearTimeout(this.#reopening);
      this.#source?.close();
      this.#source = undefined;
    };
  }

  #open(): EventSource {
    const source = new EventSource('/api/stream');
    source.onopen = () => this.#update({ online: true, connections: this.state.connections + 1 });
    source.onerror = () => {
      // A browser connects again after a lost connection, but gives up after an error answer, which Next sends while
      // the service behind it is away.
      if (source.readyState === EventSource.CLOSED)
        this.#reopening = setTimeout(() => {
          this.#source = this.#open();
        }, REOPEN_MS);
      this.#update({ online: false });
    };
    source.onmessage = ({ data }: MessageEvent<string>) => {
      const { status, series } = JSON.parse(data) as { status: Status[]; series: SeriesRow[] };
      this.#update({ status, isReported: true }, series);
    };
    return source;
  }

  #update(patch: Partial<LiveState>, series: SeriesRow[] = []) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.#listeners) listener(this.state, series);
  }
}

export const liveStream = new LiveStream();
