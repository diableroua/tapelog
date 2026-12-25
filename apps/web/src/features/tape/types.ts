/** The level whose series the tape marks: on the reference scale, with the step and the market's shift to that scale. */
export interface Highlight {
  level: number;
  step: number;
  shift: number;
  /** The chosen level, else the one pointed at in the levels window. */
  isChosen: boolean;
}
