export const LAYOUT_VERSION = 1;

/** A window by its id, or windows side by side (row) or one above another (column) with their shares of the space. */
export type LayoutNode =
  string | { dir: 'row' | 'column'; children: LayoutNode[]; sizes: number[] };

/** Where the windows of the screen are. GET and PUT /api/layout; GET gives null when there is none. */
export interface Layout {
  version: typeof LAYOUT_VERSION;
  root: LayoutNode | null;
  closed: string[];
}
