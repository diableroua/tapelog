import { expect, it } from 'vitest';
import { bps, signedUsd, usd } from './format';

it('usd changes units where rounding does', () => {
	expect([0, 999, 1000, 999_499, 999_500, 99_940_000, 99_960_000, 999_600_000].map(usd)).toEqual([
		'0',
		'999',
		'1K',
		'999K',
		'1.0M',
		'99.9M',
		'100M',
		'1.00B',
	]);
	expect(signedUsd(-43_000)).toBe('−43K');
});

it('bps has no sign for zero and a dot for unknown', () => {
	expect([1.26, -3, -0.04, null].map((value) => bps(value))).toEqual(['+1.3', '−3.0', '0.0', '·']);
});
