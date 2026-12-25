/** The unpacked bytes of a file, inflated while it is read, so a busy day is never held in memory at once. */
export async function* unpack(
  packed: Blob,
  format: 'gzip' | 'deflate-raw',
): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  const reader = packed.stream().pipeThrough(new DecompressionStream(format)).getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } catch (error) {
    // Node wraps what is wrong with the packed data in an error without a message.
    throw error instanceof Error && error.cause ? error.cause : error;
  } finally {
    // Closes the file when the reader stops early.
    await reader.cancel().catch(() => {});
  }
}
