import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { Layout } from '@tapelog/contracts';
import { parseLayout } from './parseLayout.ts';

/** The window layout of the interface, kept as a JSON file. */
export class LayoutFile {
  readonly #path: string;

  constructor(path: string) {
    this.#path = path;
  }

  /** Null when there is no file, or it is broken or of another version: the interface then uses its default. */
  read(): Layout | null {
    let text: string;
    try {
      text = readFileSync(this.#path, 'utf8');
    } catch {
      return null;
    }
    try {
      return parseLayout(JSON.parse(text));
    } catch {
      return null;
    }
  }

  /** Whole or not at all: a crash while writing leaves the old file. */
  write(layout: Layout) {
    const temp = `${this.#path}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(layout));
    renameSync(temp, this.#path);
  }
}
