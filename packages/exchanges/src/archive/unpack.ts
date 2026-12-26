const PART = 256 * 1024;

/**
 * A file read in parts, each opened, read to its end and closed. Node keeps the file behind `Blob.stream()` open
 * until garbage collection when the stream is not read to its end.
 */
function partsOf(file: Blob) {
  let at = 0;
  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(controller) {
      if (at >= file.size) {
        controller.close();
        return;
      }
      const part = await file.slice(at, at + PART).arrayBuffer();
      at += PART;
      controller.enqueue(new Uint8Array(part));
    },
  });
}

/** The unpacked bytes of a file, inflated while it is read, so a busy day is never held in memory at once. */
export async function* unpack(
  packed: Blob,
  format: 'gzip' | 'deflate-raw',
): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  const reader = partsOf(packed).pipeThrough(new DecompressionStream(format)).getReader();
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
    // When the reader stops early, frees what was read ahead at once.
    await reader.cancel().catch(() => {});
  }
}
