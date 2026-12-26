/**
 * Lets timers and messages in, such as live trades, before long work goes on. A message to oneself waits for its turn
 * like any other event, while nested timers would wait 4 ms each in a browser.
 */
export const nextTurn = () =>
  new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
