import { tip } from '../../../components';
import { GridHead } from '../GridHead';
import { incompleteNote } from '../helpers';

const CONFIRM_HINT =
	'Exchanges with a large volume at the level (80th percentile of their own levels) out of the aligned ones without gaps of over 5 min in total in the period';
const INCOMPLETE_HINT =
	'These exchanges have gaps of over 5 min in total in the period: the volume is a partial sum, and they do not confirm';

type Props = {
	/** Aligned exchanges with gaps of over 5 min in total in the period. */
	incomplete: string[];
	/** The last request for levels failed: the rows are from an earlier one. */
	error: string | undefined;
	onGoToPrice: () => void;
};

/** Head of the summary: whether it is complete and up to date. */
export function SummaryHead({ incomplete, error, onGoToPrice }: Props) {
	const note = incompleteNote(incomplete);
	return (
		<GridHead
			kind="summary"
			action={<button onClick={onGoToPrice}>Go to price</button>}
			notes={[
				error !== undefined && { text: `Levels not updated: ${error}`, tone: 'error', title: error },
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
