import { useQueryClient } from '@tanstack/react-query';
import type { Market, Venue } from '../../api';
import { Tiling, WindowMenu } from '../../components';
import { firstView } from '../../features/filters';
import {
  layoutQuery,
  placeWindows,
  repairLayout,
  windowName,
  windowsOf,
} from '../../features/layout';
import { exchangesOf } from '../../features/markets';
import styles from '../Terminal/Terminal.module.css';

const NOTHING = () => {};

/**
 * The windows of the terminal in their saved places, without content: what the server can draw. The rest depends on
 * the filters, the clock and the time zone of the browser. The filters may also hide a tape or show another type of
 * market, so the tapes are those of a new user.
 */
export function TerminalShell({ markets, venues }: { markets: Market[]; venues: Venue[] }) {
  const layout = useQueryClient().getQueryData(layoutQuery.queryKey) ?? null;
  const present = windowsOf(exchangesOf(venues, markets, firstView(markets).type));
  const content = <p className={`${styles.note} dim`}>Loading…</p>;
  return (
    <>
      <header className={styles.header}>
        <WindowMenu windows={[]} isDisabled onToggle={NOTHING} onReset={NOTHING} />
      </header>
      <Tiling
        root={placeWindows(repairLayout(layout), present)}
        windows={Object.fromEntries(present.map((id) => [id, { name: windowName(id), content }]))}
        isLocked
        onChange={NOTHING}
        onClose={NOTHING}
        empty=""
      />
    </>
  );
}
