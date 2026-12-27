import type { Market } from '../../../api';
import { Panel } from '../../../components';
import { HORIZONS } from '../constants';
import { hasNothing } from '../helpers';
import { MarkRow } from '../MarkRow';
import { MarksSummary } from '../MarksSummary';
import { useMarkKeys } from '../useMarkKeys';
import { useMarks } from '../useMarks';

/** Records what the user expects and shows what happened. */
export function MarksPanel({ market: { id, symbol, tickSize } }: { market: Market }) {
  const { view, error, add, remove } = useMarks(id);
  useMarkKeys(add);
  return (
    <Panel
      title={
        <>
          <button type="button" className="up" onClick={() => add(1)}>
            Expect up (U)
          </button>
          <button type="button" className="down" onClick={() => add(-1)}>
            Expect down (D)
          </button>
        </>
      }
      empty={
        view && hasNothing(view) && 'Press U or D when you expect a move. The result appears here.'
      }
      error={error}
    >
      <table>
        <thead>
          <tr>
            <th>Time</th>
            <th>Expect</th>
            <th>Price</th>
            {HORIZONS.map((horizon) => (
              <th key={horizon}>{horizon}</th>
            ))}
            <th />
          </tr>
        </thead>
        <tbody>
          {view && <MarksSummary symbol={symbol} own={view.own} all={view.all} />}
          {view?.marks.map((mark) => (
            <MarkRow key={mark.id} mark={mark} tickSize={tickSize} onRemove={remove} />
          ))}
        </tbody>
      </table>
    </Panel>
  );
}
