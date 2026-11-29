import { describe, expect, it } from 'vitest';
import {
	aiLeftLabel,
	aiRemaining,
	aiUsedPercent,
	canAfford,
	defaultEffort,
	effortAllowed,
	effortMultiple,
	effortPercent,
	formatBytes,
	planLabel,
	storageUsedPercent
} from './usage.js';
import type { User } from './types.js';

const usage = {
	plan: 'free',
	ai_used: 50,
	ai_allowance: 200,
	storage_used: 0,
	storage_limit: 0
};

describe('usage helpers', () => {
	it('computes percentages, capped and safe with zero limits', () => {
		expect(aiUsedPercent(usage)).toBe(25);
		expect(aiUsedPercent({ ai_used: 500, ai_allowance: 200 })).toBe(100);
		expect(aiUsedPercent({ ai_used: 0, ai_allowance: 0 })).toBe(0);
		expect(aiUsedPercent({ ai_used: 1, ai_allowance: 0 })).toBe(100);
		expect(storageUsedPercent({ storage_used: 0, storage_limit: 0 })).toBe(0);
		expect(storageUsedPercent({ storage_used: 5, storage_limit: 0 })).toBe(100);
		expect(storageUsedPercent({ storage_used: 1, storage_limit: 3 })).toBe(33);
	});

	it('formats sizes', () => {
		expect(formatBytes(4.2 * 1024 * 1024)).toBe('4.2 MB');
		expect(formatBytes(120 * 1024 * 1024)).toBe('120 MB');
		expect(formatBytes(1.5 * 1024 * 1024 * 1024)).toBe('1.5 GB');
	});

	it('labels what is left and the plan', () => {
		expect(aiLeftLabel({ usage: { ...usage, ai_used: 50_000, ai_allowance: 200_000 } })).toBe(
			'AI credit: CHF 0.15 left'
		);
		expect(aiLeftLabel({ usage: null })).toBeUndefined();
		expect(aiLeftLabel(null)).toBeUndefined();
		expect(planLabel('pro')).toBe('Pro');
		expect(planLabel('free')).toBe('Free');
		expect(planLabel(undefined)).toBe('Free');
	});
});

describe('AI effort', () => {
	const usage = (left: number, estimates = { quick: 10, standard: 40, detailed: 100 }) => ({
		plan: 'free',
		ai_used: 1000 - left,
		ai_allowance: 1000,
		storage_used: 0,
		storage_limit: 1,
		ai_run_estimates: estimates
	});
	const user = (left: number, extra: Partial<User> = {}) =>
		({ usage: usage(left), role: 'user', detailed_descriptions: false, ...extra }) as User;

	it('says what share of the tokens a run takes', () => {
		expect(effortPercent(user(1000), 'standard')).toBe(4);
		expect(effortPercent(user(1000, { role: 'admin' }), 'standard')).toBeUndefined();
		expect(
			effortPercent({ ...user(1000), usage: { ...usage(1000), ai_run_estimates: {} } }, 'quick')
		).toBeUndefined();
	});

	it('offers quick on the free plan, standard on pro, detailed by preference', () => {
		expect(defaultEffort(user(1000))).toBe('quick');
		expect(defaultEffort(user(1000, { usage: { ...usage(1000), plan: 'pro' } }))).toBe('standard');
		expect(defaultEffort(user(1000, { detailed_descriptions: true }))).toBe('detailed');
		expect(defaultEffort(user(1000, { role: 'admin' }))).toBe('standard');
	});

	it('lowers the effort to what the tokens left cover', () => {
		const detailed = { detailed_descriptions: true };
		expect(defaultEffort(user(50, detailed))).toBe('standard');
		expect(defaultEffort(user(20, detailed))).toBe('quick');
		expect(defaultEffort(user(5, detailed))).toBeNull();
		expect(canAfford(user(5), 'quick')).toBe(false);
		expect(canAfford(user(0, { role: 'admin' }), 'detailed')).toBe(true);
		// No estimate: any token left will do.
		const unknown = { ...user(5), usage: { ...usage(5), ai_run_estimates: {} } };
		expect(canAfford(unknown, 'detailed')).toBe(true);
		expect(aiRemaining(null)).toBe(Infinity);
	});

	it('keeps to the efforts the plan includes', () => {
		const free = (extra: Partial<User> = {}) =>
			user(1000, {
				usage: { ...usage(1000), ai_efforts: ['quick', 'standard'] },
				...extra
			});
		expect(effortAllowed(free(), 'detailed')).toBe(false);
		expect(effortAllowed(free(), 'standard')).toBe(true);
		expect(effortAllowed(free({ role: 'admin' }), 'detailed')).toBe(true);
		// An older backend sends no list: everything is allowed.
		expect(effortAllowed(user(1000), 'detailed')).toBe(true);
		expect(defaultEffort(free({ detailed_descriptions: true }))).toBe('standard');
	});

	it('says how many quick runs a run costs', () => {
		expect(effortMultiple(user(1000), 'detailed')).toBe(10);
		expect(effortMultiple(user(1000), 'standard')).toBe(4);
		expect(effortMultiple(user(1000), 'quick')).toBeUndefined();
		const close = { ...user(1000), usage: usage(1000, { quick: 10, standard: 12, detailed: 0 }) };
		expect(effortMultiple(close, 'standard')).toBeUndefined();
		expect(effortMultiple(close, 'detailed')).toBeUndefined();
	});
});

describe('money and token units', () => {
	it('writes francs with enough decimals for one run', async () => {
		const { formatChf, microFromChf, formatTokens } = await import('./usage.js');
		expect(formatChf(2_500_000)).toBe('CHF 2.50');
		expect(formatChf(120_000)).toBe('CHF 0.12');
		expect(formatChf(7_164)).toBe('CHF 0.007');
		expect(formatChf(300)).toBe('< CHF 0.001');
		expect(formatChf(0)).toBe('CHF 0.00');
		expect(microFromChf('0.10')).toBe(100_000);
		expect(microFromChf(' 2,5 ')).toBe(2_500_000);
		expect(microFromChf('')).toBeNull();
		expect(microFromChf('abc')).toBeNaN();
		expect(formatTokens(200000)).toBe('200k');
		expect(formatTokens(1500000)).toBe('1.5M');
		expect(formatTokens(850)).toBe('850');
	});
});
