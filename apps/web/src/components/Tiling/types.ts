import type { ReactNode } from 'react';

/** A window by its id, or windows side by side (row) or one above another (column) with their shares of the space. */
export type TileNode = string | TileSplit;
export interface TileSplit {
  dir: 'row' | 'column';
  children: TileNode[];
  sizes: number[];
}

export type Edge = 'left' | 'right' | 'top' | 'bottom';
/** Where a dragged window lands on another: beside it at an edge, or in its place (the two swap). */
export type Drop = Edge | 'centre';

/** What a window shows: its name for menus, its title bar and its content. */
export interface TileWindow {
  name: string;
  /** Shown on the title bar instead of the name. `nameId` goes on the part that names the window. */
  renderTitle?: (nameId: string) => ReactNode;
  content: ReactNode;
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The line between two shown children of the split at `path`, by their indexes; `unit` is px per unit of size. */
export interface Splitter {
  path: number[];
  dir: TileSplit['dir'];
  before: number;
  after: number;
  sizes: number[];
  unit: number;
  box: Box;
  /** The shown windows it resizes: before it and after it. */
  sides: [string[], string[]];
}
