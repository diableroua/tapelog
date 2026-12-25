/** The part of process.stdout and process.stderr used here. */
interface Output {
  write: (chunk: string | Uint8Array, ...rest: never[]) => boolean;
}

/**
 * Starts every line written to the stream with the UTC time, so nothing that prints has to add it. A stack gets the
 * same time on each of its lines and keeps its indentation. A line written in parts gets the time of its first part.
 */
export function stampLines(output: Output, now = () => new Date()) {
  const write = output.write.bind(output);
  let isLineStart = true;
  output.write = (chunk, ...rest) => {
    const text = typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString();
    if (!text) return write(chunk, ...rest);
    const time = `${now().toISOString()} `;
    const stamped = (isLineStart ? time : '') + text.replace(/\n(?=[^])/g, `\n${time}`);
    isLineStart = text.endsWith('\n');
    return write(stamped, ...rest);
  };
}
