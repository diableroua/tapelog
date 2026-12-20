/** Fewer reactions say nothing about the level, so they are dimmed. */
const MIN_REACTIONS = 10;

export function Reactions({ held, broken }: { held: number; broken: number }) {
	const total = held + broken;
	if (!total) return <span class="dim">–</span>;
	return (
		<span
			class={total < MIN_REACTIONS ? 'dim' : ''}
			title={`${Math.round((100 * held) / total)}% held of ${total}`}
		>
			{held}/{broken}
		</span>
	);
}
