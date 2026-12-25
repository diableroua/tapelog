// Tests level history as a predictor: pnpm check-levels BTCUSDT [--to D] [--holdout]
import { mkdir, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import {
  DAY,
  ReactionTracker,
  VisitDetector,
  isoDay,
  levelOf,
  type Reaction,
  type Visit,
} from '@tapelog/core';
import { Labeler } from './labels/Labeler.ts';
import { LevelCounter } from './levels/LevelCounter.ts';
import { LevelVolume } from './levels/LevelVolume.ts';
import { dropOverlaps } from './outcomes/dropOverlaps.ts';
import { FEE_BPS } from './costs.ts';
import { fixed, groupBy, replay } from './replay.ts';
import { blockBootstrap, mean } from './stats/stats.ts';

const STEPS: Record<string, number> = { BTCUSDT: 50, ETHUSDT: 2 };
const X_BPS = [20, 40];
const LOOKBACKS = { '24h': DAY, '7d': 7 * DAY };
const HORIZON = 3600_000;
const COST_BPS = 2 * FEE_BPS;
const CONDITIONS = ['held', 'broken', 'absorbed', 'absorbed-top', 'volume'] as const;

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    from: { type: 'string', default: '2026-09-20' },
    split: { type: 'string', default: '2026-11-22' },
    to: { type: 'string', default: '2026-12-19' },
    holdout: { type: 'boolean', default: false },
  },
});
const symbol = positionals[0] ?? 'BTCUSDT';
const step = STEPS[symbol];
if (!step) throw new Error(`No level step for ${symbol}`);
const fromTs = Date.parse(args.from);
const splitTs = Date.parse(args.split);
const trainTs = fromTs + 8 * DAY; // 1 day of label warm-up and 7 days of level history
const endTs = args.holdout ? Date.parse(args.to) + DAY : splitTs;

/** `tags` lists the conditions true at the visit, such as "held 24h". */
type TaggedVisit = Visit & { tags: string[] };

const labeler = new Labeler();
const detector = new VisitDetector(step);
const absorbed = new LevelCounter(7 * DAY);
const absorbedVolume = { '1': new LevelVolume(7 * DAY), '-1': new LevelVolume(7 * DAY) };
const volume = new LevelVolume(7 * DAY);
const setups = X_BPS.map((xBps) => ({
  xBps,
  past: new ReactionTracker<Visit>(step, xBps, HORIZON),
  trades: new ReactionTracker<TaggedVisit>(step, xBps, HORIZON, 1000),
  reactions: new LevelCounter(7 * DAY),
  done: [] as Reaction<TaggedVisit>[],
}));

function tagsOf(visit: Visit, reactions: LevelCounter): string[] {
  return Object.entries(LOOKBACKS).flatMap(([name, lookback]) => {
    const held = reactions.count(visit.level, 'held', visit.ts, lookback);
    const finished = held + reactions.count(visit.level, 'broken', visit.ts, lookback);
    const tags: string[] = [];
    if (finished >= 3 && held / finished >= 2 / 3) tags.push(`held ${name}`);
    if (finished >= 3 && held / finished <= 1 / 3) tags.push(`broken ${name}`);
    if (absorbed.count(visit.level, String(visit.approach), visit.ts, lookback) >= 3)
      tags.push(`absorbed ${name}`);
    if (absorbedVolume[visit.approach].rank(visit.level, visit.ts, lookback) >= 90)
      tags.push(`absorbed-top ${name}`);
    if (volume.rank(visit.level, visit.ts, lookback) >= 90) tags.push(`volume ${name}`);
    return tags;
  });
}

const { trades, missing } = await replay(symbol, fromTs, endTs, (trade) => {
  const visit = detector.push(trade);
  for (const { past, trades: entries, reactions, done } of setups) {
    if (visit) {
      past.add(visit);
      if (visit.ts >= trainTs) entries.add({ ...visit, tags: tagsOf(visit, reactions) });
    }
    for (const { visit: ended, result, exitTs } of past.push(trade))
      reactions.add(ended.level, result, exitTs);
    done.push(...entries.push(trade));
  }
  for (const { label, series, knownTs } of labeler.push(trade)) {
    if (label !== 'absorbed') continue;
    const level = levelOf(series.lastPrice, step);
    absorbed.add(level, String(series.side), knownTs);
    absorbedVolume[series.side].add(level, knownTs, series.usd);
  }
  volume.add(levelOf(trade.price, step), trade.ts, trade.price * trade.qty);
});

function report(name: string, start: number, end: number) {
  console.log(
    `\n${symbol}, ${name}: ${isoDay(start)} … ${isoDay(end - DAY)}, costs ${COST_BPS} bps`,
  );
  const rows = [];
  for (const { xBps, done } of setups) {
    const inPeriod = done
      .filter((r) => r.entryTs >= start && r.exitTs < end)
      .sort((a, b) => a.entryTs - b.entryTs);
    const names = [
      'all visits',
      ...Object.keys(LOOKBACKS).flatMap((l) => CONDITIONS.map((c) => `${c} ${l}`)),
    ];
    for (const condition of names) {
      const all =
        condition === 'all visits'
          ? inPeriod
          : inPeriod.filter((r) => r.visit.tags.includes(condition));
      const used = dropOverlaps(all);
      if (!used.length) continue;
      const sign = condition.startsWith('broken') ? -1 : 1;
      const moves = used.map((r) => r.fadeBps * sign);
      const finished = used.filter((r) => r.result !== 'none');
      const [low, high] = blockBootstrap(
        groupBy(used, (r) => isoDay(r.entryTs)).map(([, day]) => day.map((r) => r.fadeBps * sign)),
      );
      rows.push({
        X: xBps,
        condition,
        visits: all.length,
        cases: used.length,
        'held, %': fixed(
          (100 * finished.filter((r) => r.result === 'held').length) / finished.length,
        ),
        'no reaction, %': fixed(100 - (100 * finished.length) / used.length),
        'move, bps': fixed(mean(moves)),
        '95% interval': `${fixed(low)} … ${fixed(high)}`,
        'after costs': fixed(mean(moves) - COST_BPS),
        'by month': groupBy(used, (r) => isoDay(r.entryTs).slice(0, 7))
          .map(([month, m]) => `${month.slice(5)}: ${fixed(mean(m.map((r) => r.fadeBps * sign)))}`)
          .join(', '),
      });
    }
  }
  console.table(rows);
}

console.log(`\n${symbol}: ${trades} trades, ${missing} missing ids`);
report('training period', trainTs, splitTs);
if (args.holdout) report('holdout period', splitTs, endTs);

await mkdir('data', { recursive: true });
await writeFile(
  `data/levels-${symbol}.json`,
  JSON.stringify(setups.map(({ xBps, done }) => ({ xBps, done }))),
);
