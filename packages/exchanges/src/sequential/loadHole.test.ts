import { DAY, HOUR, MINUTE, isoDay } from '@tapelog/core';
import { describe, expect, it } from 'vitest';
import { loadHole, type Options, type SequentialTrade, type Sources } from './loadHole.ts';

/** One trade an hour from day 0, id 100 and on. Now is 12:00 of day 3. */
const all: SequentialTrade[] = Array.from({ length: 84 }, (_, i) => ({
  id: 100 + i,
  ts: i * HOUR,
  price: 1,
  qty: 1,
  side: 1,
}));
const point = (i: number) => ({ id: all[i]!.id, ts: all[i]!.ts });

function setup(published = ['1970-01-01', '1970-01-02', '1970-01-03']) {
  const used: string[] = [];
  const sources: Sources = {
    readDay: async (day) => {
      used.push(day);
      return published.includes(day) ? [all.filter((t) => isoDay(t.ts) === day)] : undefined;
    },
    tradesFrom: async (id) => {
      used.push(`rest ${id}`);
      return all.filter((t) => t.id >= id).slice(0, 10);
    },
    tradesSince: async (ts) => {
      used.push(`since ${ts / HOUR}`);
      return all.filter((t) => t.ts >= ts).slice(0, 10);
    },
    restDepthMs: 2 * DAY,
    now: () => 3 * DAY + 12 * HOUR,
  };
  return { used, sources };
}

const binance: Options = { name: 'Binance', isFirst: (trade) => trade.id === 1 };

async function load(hole: Parameters<typeof loadHole>[0], sources: Sources, options = binance) {
  const ids: number[] = [];
  for await (const batch of loadHole(hole, sources, options)) ids.push(...batch.map((t) => t.id));
  return ids;
}
const ids = (from: number, to: number) => all.slice(from, to).map((t) => t.id);

describe('loadHole', () => {
  it('starts from archives and finishes today through REST', async () => {
    const { used, sources } = setup();
    expect(await load({ after: undefined, fromTs: DAY, before: point(80) }, sources)).toEqual(
      ids(24, 80),
    );
    expect(used).toEqual(['1970-01-02', '1970-01-03', 'rest 172']);
  });

  it('continues after a stored trade in the middle of a day', async () => {
    const { used, sources } = setup();
    expect(await load({ after: point(30), fromTs: 0, before: point(50) }, sources)).toEqual(
      ids(31, 50),
    );
    expect(used).toEqual(['1970-01-02', '1970-01-03']);
  });

  it('refuses an archive that ends before the hole does', { timeout: 2000 }, async () => {
    const { used, sources } = setup();
    const broken = {
      ...sources,
      readDay: async (day: string) => {
        if (used.length > 10) throw new Error('reads the same archive without end');
        const [trades] = (await sources.readDay(day)) as SequentialTrade[][];
        return [trades!.filter((t) => t.id !== 112)];
      },
    };
    const hole = { after: point(11), fromTs: 0, before: point(13) };
    await expect(load(hole, broken)).rejects.toThrow('Missing trades 112–112');
    expect(used).toEqual(['1970-01-01']);
  });

  it('refuses a REST answer without the next trades', async () => {
    const { sources } = setup();
    const broken = { ...sources, tradesFrom: async () => all.slice(81) };
    await expect(load({ after: point(79), fromTs: 0, before: point(81) }, broken)).rejects.toThrow(
      'Missing trades',
    );
  });

  it('asks for an unpublished archive only once', async () => {
    const { used, sources } = setup(['1970-01-01']);
    await load({ after: point(48), fromTs: 0, before: point(80) }, sources);
    expect(used.filter((name) => name === '1970-01-03')).toHaveLength(1);
    expect(used.filter((name) => name.startsWith('rest')).length).toBeGreaterThan(2);
  });

  it('uses REST when a day is not published yet', async () => {
    const { used, sources } = setup(['1970-01-01']);
    expect(await load({ after: point(20), fromTs: 0, before: point(50) }, sources)).toEqual(
      ids(21, 50),
    );
    expect(used.slice(0, 3)).toEqual(['1970-01-01', '1970-01-02', 'rest 124']);
  });

  it('yields nothing for an empty hole', async () => {
    const { used, sources } = setup();
    expect(await load({ after: point(5), fromTs: 0, before: point(6) }, sources)).toEqual([]);
    expect(used).toEqual([]);
  });

  it('takes a short hole from the archive when REST no longer has it', async () => {
    const { used, sources } = setup();
    expect(await load({ after: point(23), fromTs: 0, before: point(25) }, sources)).toEqual([124]);
    expect(used).toEqual(['1970-01-01', '1970-01-02']);
  });

  describe('for a ticker that appeared later than the history starts', () => {
    /** Listed at 10:00 of day 1, its first trade has id 1. */
    const listed = all.slice(34).map((trade, i) => ({ ...trade, id: i + 1 }));
    const listing = (trades: SequentialTrade[], published: string[], restDepthMs = 2 * DAY) => ({
      ...setup().sources,
      readDay: async (day: string) =>
        published.includes(day) ? [trades.filter((t) => isoDay(t.ts) === day)] : undefined,
      tradesFrom: async (id: number) => trades.filter((t) => t.id >= id).slice(0, 10),
      tradesSince: async (ts: number) => trades.filter((t) => t.ts >= ts).slice(0, 10),
      restDepthMs,
    });
    const hole = { after: undefined, fromTs: 0, before: listed[30]! };
    const expected = listed.slice(0, 30).map((t) => t.id);

    it('starts from its first trade', async () => {
      expect(await load(hole, listing(listed, ['1970-01-02', '1970-01-03']))).toEqual(expected);
      expect(await load(hole, listing(listed, [], Infinity))).toEqual(expected);
    });

    it('finds nothing when the hole ends with its first trade', async () => {
      expect(await load({ ...hole, before: listed[0]! }, listing(listed, []))).toEqual([]);
      expect(await load({ ...hole, before: listed[0]! }, listing(listed, ['1970-01-02']))).toEqual(
        [],
      );
    });

    it('refuses to start in the middle when archives are missing', async () => {
      const later = listed.map((trade) => ({ ...trade, id: trade.id + 500 }));
      const late = { ...hole, before: later[30]! };
      await expect(load(late, listing(later, ['1970-01-02']))).rejects.toThrow('no archive');
    });
  });

  it('refuses data with missing trades', async () => {
    const { sources } = setup();
    const broken = { ...sources, readDay: async () => [all.filter((t) => t.id !== 110)] };
    await expect(load({ after: undefined, fromTs: 0, before: point(50) }, broken)).rejects.toThrow(
      'Missing trades 110–110',
    );
  });

  describe('with archive days that start 8 h before UTC midnight', () => {
    const offset = -8 * HOUR;
    const okx: Options = { name: 'OKX', dayOffsetMs: offset };
    /** Archive days named by UTC+8 dates. */
    const local = (published: string[]) => {
      const { used, sources } = setup();
      const readDay = async (day: string) => {
        used.push(day);
        return published.includes(day)
          ? [all.filter((t) => isoDay(t.ts - offset) === day)]
          : undefined;
      };
      return { used, sources: { ...sources, readDay } };
    };

    it('reads the days by their own boundaries', async () => {
      const { used, sources } = local(['1970-01-01', '1970-01-02']);
      expect(await load({ after: point(10), fromTs: 0, before: point(20) }, sources, okx)).toEqual(
        ids(11, 20),
      );
      expect(used).toEqual(['1970-01-01', '1970-01-02']);
    });

    it('starts the history at its start time, not at the start of the archive day', async () => {
      const { used, sources } = local(['1970-01-01', '1970-01-02', '1970-01-03']);
      const hole = { after: undefined, fromTs: DAY, before: point(50) };
      expect(await load(hole, sources, { ...okx, isFirst: () => false })).toEqual(ids(24, 50));
      expect(used).toEqual(['1970-01-02', '1970-01-03']);
    });

    it('starts the history at the listing when it is later than the start time', async () => {
      const { sources } = local(['1970-01-02', '1970-01-03']);
      const hole = { after: undefined, fromTs: DAY, before: point(50) };
      expect(await load(hole, sources, { ...okx, listedTs: 30 * HOUR })).toEqual(ids(30, 50));
    });

    it('uses REST for a day that has not closed yet', async () => {
      // Now is 12:00 UTC of day 3, so the archive day from 16:00 of day 2 is still open.
      const { used, sources } = local(['1970-01-01', '1970-01-02', '1970-01-03']);
      expect(await load({ after: point(66), fromTs: 0, before: point(70) }, sources, okx)).toEqual(
        ids(67, 70),
      );
      expect(used).toEqual(['rest 167']);
    });
  });

  describe('for a ticker with a known listing time', () => {
    /** Listed at 10:00 of day 1, its first trade has id 500. */
    const listed = all.slice(34).map((trade, i) => ({ ...trade, id: 500 + i }));
    const listing = (published: string[]) => ({
      ...setup().sources,
      readDay: async (day: string) =>
        published.includes(day) ? [listed.filter((t) => isoDay(t.ts) === day)] : undefined,
      tradesSince: async (ts: number) => listed.filter((t) => t.ts >= ts).slice(0, 10),
    });
    const hole = { after: undefined, fromTs: 0, before: listed[30]! };
    const options: Options = { name: 'OKX', listedTs: listed[0]!.ts };

    it('starts from the listing without the archives before it', async () => {
      const expected = listed.slice(0, 30).map((t) => t.id);
      expect(await load(hole, listing(['1970-01-02', '1970-01-03']), options)).toEqual(expected);
    });

    it('refuses to pass a day without an archive after the listing', async () => {
      await expect(load(hole, listing(['1970-01-03']), options)).rejects.toThrow(
        'OKX has no archive',
      );
    });
  });

  it('refuses to pass a day without an archive when nothing proves the start', async () => {
    const { sources } = setup(['1970-01-02']);
    await expect(
      load({ after: undefined, fromTs: 0, before: point(50) }, sources, { name: 'OKX' }),
    ).rejects.toThrow('OKX has no archive for this history');
  });
});

describe('choosing between an archive and REST in a closed day that REST still has', () => {
  /** One trade every 5 min from day 0, id 1000 and on. Now is 12:00 of day 3, so days 0–2 are closed. */
  const STEP = 5 * MINUTE;
  const fine: SequentialTrade[] = Array.from({ length: (3 * DAY + 12 * HOUR) / STEP }, (_, i) => ({
    id: 1000 + i,
    ts: i * STEP,
    price: 1,
    qty: 1,
    side: 1,
  }));
  const at = (i: number) => ({ id: fine[i]!.id, ts: fine[i]!.ts });
  const sources = (used: string[]): Sources => ({
    readDay: async (day) => {
      used.push(day);
      return [fine.filter((t) => isoDay(t.ts) === day)];
    },
    tradesFrom: async (id) => {
      used.push(`rest ${id}`);
      return fine.filter((t) => t.id >= id).slice(0, 10);
    },
    tradesSince: async () => {
      throw new Error('not expected: the hole starts after a stored trade');
    },
    restDepthMs: 2 * DAY,
    now: () => 3 * DAY + 12 * HOUR,
  });
  const loadFine = async (from: number, to: number) => {
    const used: string[] = [];
    const got = await load({ after: at(from), fromTs: 0, before: at(to) }, sources(used), binance);
    return { used, got };
  };
  // Trade 600 is at 02:00 of day 2 (1970-01-03), 576 at its midnight.

  it('takes a hole shorter than 30 min from REST, without downloading the archive', async () => {
    // 25 min: trades 601–604 lie between 02:00 and 02:25.
    const { used, got } = await loadFine(600, 605);
    expect(got).toEqual([1601, 1602, 1603, 1604]);
    expect(used).toEqual(['rest 1601']);
  });

  it('takes a hole of 30 min from the archive of its closed day', async () => {
    const { used, got } = await loadFine(600, 606);
    expect(got).toEqual([1601, 1602, 1603, 1604, 1605]);
    expect(used).toEqual(['1970-01-03']);
  });

  it('takes a short end of a closed day from REST and the long rest of the hole from the next archive', async () => {
    // From 23:40 of day 1 to 02:00 of day 2: 20 min in day 1, then 2 h in day 2.
    const { used, got } = await loadFine(572, 600);
    expect(got).toEqual(Array.from({ length: 27 }, (_, i) => 1573 + i));
    // REST gives 10 trades, to 00:45 of day 2; 75 min are left there, so its archive is read.
    expect(used).toEqual(['rest 1573', '1970-01-03']);
  });
});
