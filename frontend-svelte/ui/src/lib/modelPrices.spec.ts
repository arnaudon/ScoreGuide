import { describe, expect, it } from 'vitest';
import { formatPrices, parsePrices } from './modelPrices.js';

describe('model prices', () => {
	it('reads "model = input / output" lines', () => {
		expect(parsePrices('infomaniak:a/b = 0.60 / 3\n\n  x=1/2 ')).toEqual({
			'infomaniak:a/b': { input: 0.6, output: 3 },
			x: { input: 1, output: 2 }
		});
		expect(parsePrices('')).toEqual({});
	});

	it('refuses malformed lines', () => {
		for (const bad of ['m = 1', '= 1 / 2', 'm 1 / 2', 'm = -1 / 2', 'm = a / 2', 'm = 1 / 2 / 3']) {
			expect(parsePrices(bad)).toBeNull();
		}
	});

	it('writes them back sorted, two decimals', () => {
		const text = formatPrices({ z: { input: 1, output: 2.5 }, a: { input: 0.6, output: 3 } });
		expect(text).toBe('a = 0.60 / 3.00\nz = 1.00 / 2.50');
		expect(parsePrices(text)).toEqual({
			a: { input: 0.6, output: 3 },
			z: { input: 1, output: 2.5 }
		});
	});
});
