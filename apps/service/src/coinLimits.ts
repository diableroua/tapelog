import type { CoinLimits } from '@tapelog/engine';

const DAY_MS = 24 * 60 * 60 * 1000;

type Env = Record<string, string | undefined>;

function readPositive(env: Env, name: string, byDefault: number): number {
  const text = env[name];
  if (text === undefined) return byDefault;
  const value = Number(text);
  if (!(value > 0 && Number.isFinite(value)))
    throw new Error(`${name} must be a positive number, not "${text}"`);
  return value;
}

/** The turnover limits of coins, see Recording on the server in docs/spec.md. */
export function readCoinLimits(env: Env): CoinLimits {
  const inUsd = readPositive(env, 'TAPELOG_COIN_IN_USD', 100_000_000);
  const outUsd = readPositive(env, 'TAPELOG_COIN_OUT_USD', 50_000_000);
  const outDays = readPositive(env, 'TAPELOG_COIN_OUT_DAYS', 3);
  if (outUsd > inUsd)
    throw new Error(
      `TAPELOG_COIN_OUT_USD (${outUsd}) must not be above TAPELOG_COIN_IN_USD (${inUsd})`,
    );
  return { inUsd, outUsd, outMs: outDays * DAY_MS };
}
