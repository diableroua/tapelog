import type { ComponentChildren } from 'preact';

/** A window by its id, or windows side by side (row) or one above another (column) with their shares of the space. */
export type TileNode = string | TileSplit;
export type TileSplit = { dir: 'row' | 'column'; children: TileNode[]; sizes: number[] };

export type Edge = 'left' | 'right' | 'top' | 'bottom';
/** Where a dragged window lands on another: beside it at an edge, or in its place (the two swap). */
export type Drop = Edge | 'centre';

/** What a window shows: its name for menus, its title bar and its content. */
export type TileWindow = { name: string; title?: ComponentChildren; content: ComponentChildren };

export type Box = { left: number; top: number; width: number; height: number };
