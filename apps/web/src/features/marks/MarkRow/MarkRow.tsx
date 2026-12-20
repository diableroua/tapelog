import type { Mark } from '../../../api';
import { bps, exactPrice, time, tone } from '../../../lib';

export function MarkRow({ mark, onRemove }: { mark: Mark; onRemove: (id: number) => void }) {
	return (
		<tr>
			<td>{time(mark.ts)}</td>
			<td class={tone(mark.direction)}>{mark.direction === 1 ? 'up' : 'down'}</td>
			<td>{exactPrice(mark.price)}</td>
			{mark.moves.map((move, i) => (
				<td key={i} class={tone(move)}>
					{bps(move)}
				</td>
			))}
			<td>
				<button title="Delete mark" onClick={() => onRemove(mark.id)}>
					×
				</button>
			</td>
		</tr>
	);
}
