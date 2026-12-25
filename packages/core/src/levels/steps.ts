/** Base level step as a share of price. */
const STEP_SHARE = 0.0002;
const OFFERED = 5;

const isMultiple = (value: number, of: number) => {
  const ratio = value / of;
  return Math.round(ratio) >= 1 && Math.abs(ratio - Math.round(ratio)) < 1e-6;
};

/** 1, 2 and 5 times powers of ten, starting from the power at or below `from`. Parsed from text to stay exact. */
function* roundNumbers(from: number): Generator<number> {
  for (let power = Math.floor(Math.log10(from) + 1e-9); ; power++) {
    for (const digit of [1, 2, 5]) yield Number(`${digit}e${power}`);
  }
}

/** The round number closest to 0.02% of price that prices of this tick size can form. */
export function baseStepFor(price: number, tickSize: number): number {
  const target = Math.max(price * STEP_SHARE, tickSize);
  let best: number | undefined;
  for (const step of roundNumbers(target)) {
    if (!isMultiple(step, tickSize)) continue;
    if (best !== undefined && step / target >= target / best) return best;
    best = step;
    if (step >= target) return best;
  }
  throw new Error('Unreachable');
}

/** Larger steps for the interface: each is a multiple of the base one. */
export function stepsFrom(baseStep: number): number[] {
  const steps: number[] = [];
  for (const step of roundNumbers(baseStep)) {
    if (isMultiple(step, baseStep)) steps.push(step);
    if (steps.length === OFFERED) return steps;
  }
  return steps;
}
