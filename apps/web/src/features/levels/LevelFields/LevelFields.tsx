import type { JSX } from 'react';
import type { LevelRow } from '../../../api';
import { LABEL_LETTERS, signedUsd, time, tone, usd } from '../../../lib';
import type { Field } from '../constants';
import { Reactions } from '../Reactions';
import { VolumeBar } from '../VolumeBar';

interface Props {
  row: LevelRow;
  fields: Field[];
  /** Volume of the largest level of the column, for the length of the bar. */
  maxUsd: number;
  labels: boolean;
}

const VALUES: Record<Field, (row: LevelRow, maxUsd: number, labels: boolean) => JSX.Element> = {
  volume: (row, maxUsd) => <VolumeBar buyUsd={row.buyUsd} sellUsd={row.sellUsd} maxUsd={maxUsd} />,
  delta: ({ buyUsd, sellUsd }) => (
    <span className={tone(buyUsd - sellUsd)}>{signedUsd(buyUsd - sellUsd)}</span>
  ),
  trades: (row) => <span>{row.trades.toLocaleString('en-US')}</span>,
  recent: (row) => <span>{Math.round(100 * row.recentShare)}%</span>,
  visits: (row) => <span>{row.visits}</span>,
  reactions: (row) => <Reactions held={row.held} broken={row.broken} />,
  largest: ({ largest }, _, labels) => (
    <span className={largest ? tone(largest.side) : ''}>
      {largest ? usd(largest.usd) : '–'}
      {labels && largest?.label && <b> {LABEL_LETTERS[largest.label]}</b>}
    </span>
  ),
  lastVisit: (row) => <span>{row.lastVisitTs ? time(row.lastVisitTs, false) : '–'}</span>,
};

/** Values of one level of one market. */
export function LevelFields({ row, fields, maxUsd, labels }: Props) {
  return (
    <>
      {fields.map((field) => (
        <span key={field}>{VALUES[field](row, maxUsd, labels)}</span>
      ))}
    </>
  );
}
