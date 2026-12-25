import { tip } from '../../../components';
import { GridHead } from '../GridHead';
import { incompleteNote } from '../helpers';

const CONFIRM_HINT =
  'Exchanges with a large volume at the level (80th percentile of their own levels) out of the aligned ones without gaps of over 5 min in total in the period';
const INCOMPLETE_HINT =
  'These exchanges have gaps of over 5 min in total in the period: the volume is a partial sum, and they do not confirm';
const FOLLOW_HINT =
  'Scrolls the levels back to the price when its line leaves the view. Waits while the pointer is over the levels or the keyboard focus is in them.';

interface Props {
  /** Aligned exchanges with gaps of over 5 min in total in the period. */
  incomplete: string[];
  /** The last request for levels failed: the rows are from an earlier one. */
  error: string | undefined;
  onGoToPrice: () => void;
  /** The levels scroll by themselves to keep the price in view. */
  followPrice: boolean;
  onFollowPrice: (followPrice: boolean) => void;
}

/** Head of the summary: whether it is complete and up to date. */
export function SummaryHead({ incomplete, error, onGoToPrice, followPrice, onFollowPrice }: Props) {
  const note = incompleteNote(incomplete);
  return (
    <GridHead
      kind="summary"
      action={
        <>
          <button type="button" onClick={onGoToPrice}>
            Go to price
          </button>
          <label {...tip(FOLLOW_HINT)}>
            <input
              type="checkbox"
              checked={followPrice}
              onChange={(event) => onFollowPrice(event.currentTarget.checked)}
            />
            Follow price
          </label>
        </>
      }
      notes={[
        error !== undefined && {
          text: `Levels not updated: ${error}`,
          tone: 'error',
          title: error,
        },
        note !== null && {
          text: note,
          tone: 'warn',
          title: INCOMPLETE_HINT,
        },
      ]}
    >
      <span>Price</span>
      <span>Volume</span>
      <span {...tip(CONFIRM_HINT)}>Conf.</span>
    </GridHead>
  );
}
