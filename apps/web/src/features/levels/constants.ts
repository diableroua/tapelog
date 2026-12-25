export const FIELDS = {
  volume: { name: 'Volume', title: 'Market buys (green) and sells (red), USD' },
  delta: { name: 'Delta', title: 'Market buys minus market sells, USD' },
  trades: { name: 'Trades', title: '' },
  recent: { name: 'Recent', title: 'Share of the volume traded in the second half of the period' },
  visits: { name: 'Visits', title: 'Times price came back to the level' },
  reactions: {
    name: 'Held/broken',
    title:
      'From the entry price, which came first within the horizon: the reaction size back (held) or further (broken). Random movement gives about half.',
  },
  largest: {
    name: 'Largest',
    title: 'Largest series that ended here, with its label when labels are on',
  },
  lastVisit: { name: 'Last visit', title: '' },
};
export type Field = keyof typeof FIELDS;

/** Fields of a group while several exchanges share the screen. */
export const COMPACT_FIELDS: Field[] = ['volume', 'delta', 'visits', 'reactions'];
/** Fields of the only group shown. */
export const ALL_FIELDS = Object.keys(FIELDS) as Field[];
