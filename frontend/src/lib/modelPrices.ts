/** A model's price in CHF per million tokens (matches `app.plans.ModelPrice`). */
export interface ModelPrice {
	input: number;
	output: number;
}

const NUMBER = /^\d+(\.\d+)?$/;

/**
 * "model = input / output" lines (CHF per 1M tokens) to an object; null when
 * a line is malformed.
 */
export function parsePrices(text: string): Record<string, ModelPrice> | null {
	const prices: Record<string, ModelPrice> = {};
	for (const line of text.split('\n')) {
		if (!line.trim()) continue;
		const at = line.lastIndexOf('=');
		const name = line.slice(0, at).trim();
		const parts = line
			.slice(at + 1)
			.split('/')
			.map((p) => p.trim());
		if (at < 1 || !name || parts.length !== 2 || !parts.every((p) => NUMBER.test(p))) {
			return null;
		}
		prices[name] = { input: Number(parts[0]), output: Number(parts[1]) };
	}
	return prices;
}

/** The inverse of `parsePrices`, for the admin textarea (sorted by model). */
export function formatPrices(prices: Record<string, ModelPrice>): string {
	return Object.entries(prices)
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([name, p]) => `${name} = ${p.input.toFixed(2)} / ${p.output.toFixed(2)}`)
		.join('\n');
}
