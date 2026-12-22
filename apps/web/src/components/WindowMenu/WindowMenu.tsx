import styles from './WindowMenu.module.css';

type Props = {
	windows: { id: string; name: string; isOpen: boolean }[];
	onToggle: (id: string, isOpen: boolean) => void;
	onReset: () => void;
};

/** Opens and closes windows, and puts them all back where they were at first. */
export function WindowMenu({ windows, onToggle, onReset }: Props) {
	return (
		<details class={styles.menu}>
			<summary>Windows</summary>
			<div class={styles.list}>
				{windows.map(({ id, name, isOpen }) => (
					<label key={id}>
						<input
							type="checkbox"
							checked={isOpen}
							onChange={(event) => onToggle(id, event.currentTarget.checked)}
						/>
						{name}
					</label>
				))}
				<button onClick={onReset}>Reset layout</button>
			</div>
		</details>
	);
}
