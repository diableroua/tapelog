import { DraftInput } from '../../../components';
import { parseMinSize } from '../helpers';
import styles from './MinSizeInput.module.css';

type Props = { value: number; onChange: (minUsd: number) => void };

export function MinSizeInput({ value, onChange }: Props) {
	const commit = (text: string) => {
		const minUsd = parseMinSize(text);
		if (minUsd !== undefined) onChange(minUsd);
	};
	return (
		<label title="Smallest series in the tape, thousands of USD. The tape never shows series below the top 10% by size over 24 h">
			Min $K
			<DraftInput
				class={styles.input}
				inputMode="decimal"
				placeholder="top 10%"
				value={value ? String(value / 1000) : ''}
				onCommit={commit}
			/>
		</label>
	);
}
