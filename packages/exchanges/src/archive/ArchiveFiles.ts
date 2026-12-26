/**
 * Where a connector keeps its daily archives, by file name. The service has a folder on the disk (`node/`). A file is a
 * Blob, so any part of it can be read without holding the rest.
 */
export interface ArchiveFiles {
  /** Empty when nothing was saved yet. */
  names(): Promise<string[]>;
  open(name: string): Promise<Blob>;
  /** Saves the body while it arrives, replacing a file of the same name. */
  write(name: string, body: ReadableStream<Uint8Array>): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  /** Does nothing when there is no such file. */
  delete(name: string): Promise<void>;
}
