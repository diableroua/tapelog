const SILENCE_MS = 15_000;
const MAX_DELAY_MS = 30_000;
const PING_MS = 5000;

interface Options {
  /** Names the connection in the log, for example the exchange and the ticker. */
  name: string;
  /** Throw to restart the socket: the new connection then shows whether anything was lost. */
  onMessage: (data: string) => void;
  onState: (isConnected: boolean) => void;
  /**
   * Called on every connection and reconnection, for example to subscribe. `restart` closes this connection and
   * opens a new one, as a throw would; it does nothing once the connection is replaced.
   */
  onOpen?: (send: (message: string) => void, restart: () => void) => void;
  /**
   * True for the message that confirms the subscription. Until it comes, the connection is not reported as
   * connected and the delay before the next one keeps growing: pongs do not show that trades will come.
   * Without it, the first message counts.
   */
  isSubscribed?: (data: string) => boolean;
  /** Sent every 5 s while the socket is open. The reply is passed to onMessage like any other message. */
  ping?: string;
}

/**
 * Keeps a WebSocket alive: reconnects with a growing random delay when it drops, goes silent or a handler throws.
 * A throw inside a WebSocket event handler would crash the service, so it is logged instead.
 * An outage is logged when it starts and when it ends. Attempts in between are not, unless one throws a new error.
 */
export function openSocket(url: string, options: Options): () => void {
  const { name, onMessage, onState, onOpen, isSubscribed, ping } = options;
  let socket: WebSocket | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pinger: ReturnType<typeof setInterval> | undefined;
  let failures = 0;
  /** The outage that is logged and not over, with the last error logged for it. */
  let outage: { sinceTs: number; error: string | undefined } | undefined;

  const connect = () => {
    const current = new WebSocket(url);
    let isConfirmed = false;
    /** When the last message came. A loss is noticed later: after 15 s of silence, or when the PC wakes up. */
    let aliveTs: number | undefined;
    const logFailure = (reason: string, error?: unknown) => {
      const text = error === undefined ? undefined : String(error);
      if (outage && (text === undefined || text === outage.error)) return;
      const line = `${name}: ${isConfirmed ? 'connection lost' : 'not connected'}, ${reason}`;
      if (text === undefined) console.error(line);
      else console.error(line, error);
      const sinceTs = (isConfirmed ? aliveTs : outage?.sinceTs) ?? Date.now();
      outage = { sinceTs, error: text };
    };
    const reconnect = (reason: string, error?: unknown) => {
      if (socket !== current) return;
      logFailure(reason, error);
      socket = undefined;
      current.close();
      onState(false);
      clearTimeout(timer);
      clearInterval(pinger);
      timer = setTimeout(connect, Math.random() * Math.min(MAX_DELAY_MS, 1000 * 2 ** failures++));
    };
    /** Trades may have been lost with the failed call, so the stream starts again on a new connection. */
    const safely = (what: string, run: () => void) => {
      try {
        run();
      } catch (error) {
        reconnect(`${what} failed`, error);
      }
    };
    const expectMessage = () => {
      clearTimeout(timer);
      timer = setTimeout(reconnect, SILENCE_MS, `nothing received for ${SILENCE_MS / 1000} s`);
    };
    const confirm = (data: string) => {
      if (isConfirmed || !(isSubscribed?.(data) ?? true)) return;
      isConfirmed = true;
      failures = 0;
      if (outage) {
        const seconds = Math.round((Date.now() - outage.sinceTs) / 1000);
        console.error(`${name}: connected after ${seconds} s without a connection`);
        outage = undefined;
      }
      onState(true);
    };
    socket = current;
    expectMessage();
    current.onopen = () => {
      if (socket !== current) return;
      const send = (message: string) => current.send(message);
      if (ping !== undefined) pinger = setInterval(send, PING_MS, ping);
      safely('subscribing', () => onOpen?.(send, () => reconnect('restarted by the connector')));
    };
    // Any message, a pong too, shows that the connection is alive.
    current.onmessage = ({ data }) => {
      if (socket !== current) return;
      aliveTs = Date.now();
      expectMessage();
      safely('reading a message', () => {
        const text = String(data);
        confirm(text);
        onMessage(text);
      });
    };
    // An error is always followed by a close, which has the code; the error itself says nothing in Node.
    current.onclose = ({ code, reason }) =>
      reconnect(`closed with code ${code}${reason ? ` (${reason})` : ''}`);
  };

  connect();
  return () => {
    const current = socket;
    socket = undefined;
    clearTimeout(timer);
    clearInterval(pinger);
    current?.close();
  };
}
