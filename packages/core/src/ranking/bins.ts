// Stored ranks depend on these: a change makes old rows incomparable with new ones.
const SIZE_STEP = 0.01;
export const SIZE_BINS = 2400;
const EFFECT_STEP_BPS = 0.01;
export const EFFECT_BINS = 20_001;
export const sizeBin = (usd: number) => Math.floor(Math.log(Math.max(usd, 1)) / SIZE_STEP);
export const effectBin = (bps: number) => Math.round(bps / EFFECT_STEP_BPS) + (EFFECT_BINS - 1) / 2;
