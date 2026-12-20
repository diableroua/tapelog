// Tests labels on history: pnpm check-history BTCUSDT [--from D] [--to D] [--split D] [--slippage BPS] [--holdout]
import { mkdir, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { DAY, isoDay, type Side } from '@tapelog/core';
import { Labeler, type Label, type LabelEvent } from './labels/Labeler.ts';
import { OutcomeTracker, type Outcome } from './outcomes/OutcomeTracker.ts';
import { dropOverlaps } from './outcomes/dropOverlaps.ts';
import { FEE_BPS, fixed as f, groupBy, replay } from './replay.ts';
import { blockBootstrap, mean, median } from './stats/stats.ts';

const HORIZONS = [5, 15, 60].map((min) => min * 60_000);
/** Trade direction relative to the series side, see docs/hypotheses.md. */
const DIRECTION: Record<Label, Side> = { pushed: 1, absorbed: -1, reverted: -1 };

type Signal = LabelEvent & { side: Side };

const { values: args, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		from: { type: 'string', default: '2026-09-20' },
		to: { type: 'string', default: '2026-12-19' },
		split: { type: 'string', default: '2026-11-22' },
		slippage: { type: 'string', default: '0' },
		holdout: { type: 'boolean', default: false },
	},
});
const symbol = positionals[0] ?? 'BTCUSDT';
const costBps = 2 * (FEE_BPS + Number(args.slippage));
const fromTs = Date.parse(args.from);
const splitTs = Date.parse(args.split);
// Without --holdout the holdout period is not even loaded.
const endTs = args.holdout ? Date.parse(args.to) + DAY : splitTs;

const labeler = new Labeler();
const tracker = new OutcomeTracker<Signal>(1000, HORIZONS);
const outcomes: Outcome<Signal>[] = [];
/** Price of the first trade in each second, 0 if there were none. */
const seconds = new Float64Array((endTs - fromTs) / 1000);

const { trades, missing } = await replay(symbol, fromTs, endTs, (trade) => {
	const second = Math.floor((trade.ts - fromTs) / 1000);
	if (seconds[second] === 0) seconds[second] = trade.price;
	for (const outcome of tracker.push(trade)) outcomes.push(outcome);
	for (const event of labeler.push(trade)) {
		tracker.add({ ...event, side: (event.series.side * DIRECTION[event.label]) as Side });
	}
});

/** Mean move over the horizon by hour of day: the baseline for a buy. */
function hourlyDrift(start: number, end: number, horizonMs: number): number[] {
	const sums = new Array<number>(24).fill(0);
	const counts = new Array<number>(24).fill(0);
	const shift = horizonMs / 1000;
	const last = (end - fromTs) / 1000 - shift;
	for (let s = (start - fromTs) / 1000; s < last; s++) {
		const a = seconds[s]!;
		const b = seconds[s + shift]!;
		if (a === 0 || b === 0) continue;
		const hour = Math.floor(s / 3600) % 24;
		sums[hour]! += (b / a - 1) * 10_000;
		counts[hour]!++;
	}
	return sums.map((sum, hour) => sum / counts[hour]!);
}

function report(name: string, start: number, end: number) {
	console.log(`\n${symbol}, ${name}: ${isoDay(start)} … ${isoDay(end - DAY)}, costs ${costBps} bps`);
	const rows = [];
	for (const label of Object.keys(DIRECTION) as Label[]) {
		for (const horizonMs of HORIZONS) {
			const all = outcomes.filter(
				(o) => o.event.label === label && o.horizonMs === horizonMs && o.entryTs >= start && o.exitTs < end,
			);
			const used = dropOverlaps(all);
			if (!used.length) continue;
			const drift = hourlyDrift(start, end, horizonMs);
			const gross = used.map((o) => o.retBps);
			const base = mean(used.map((o) => o.event.side * drift[new Date(o.entryTs).getUTCHours()]!));
			const [low, high] = blockBootstrap(
				groupBy(used, (o) => isoDay(o.entryTs)).map(([, d]) => d.map((o) => o.retBps)),
			);
			rows.push({
				label,
				min: horizonMs / 60_000,
				labels: all.length,
				cases: used.length,
				'move, bps': f(mean(gross)),
				'95% interval': `${f(low)} … ${f(high)}`,
				median: f(median(gross)),
				baseline: f(base),
				'after costs': f(mean(gross) - costBps),
				'positive, %': f((100 * gross.filter((r) => r > costBps).length) / gross.length),
				'by month': groupBy(used, (o) => isoDay(o.entryTs).slice(0, 7))
					.map(([month, m]) => `${month.slice(5)}: ${f(mean(m.map((o) => o.retBps)))}`)
					.join(', '),
			});
		}
	}
	console.table(rows);
}

console.log(`\n${symbol}: ${trades} trades, ${missing} missing ids`);
report('training period', fromTs + DAY, splitTs);
if (args.holdout) report('holdout period', splitTs, endTs);

await mkdir('data', { recursive: true });
await writeFile(`data/outcomes-${symbol}.json`, JSON.stringify(outcomes));
