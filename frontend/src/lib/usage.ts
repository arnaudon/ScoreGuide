import type { UsageSummary, User } from '#lib/types.js';
import * as m from '#lib/paraglide/messages.js';

/** Share of the account's AI tokens already used, 0-100. */
export function aiUsedPercent(usage: Pick<UsageSummary, 'ai_used' | 'ai_allowance'>): number {
	if (usage.ai_allowance <= 0) return usage.ai_used > 0 ? 100 : 0;
	return Math.min(100, Math.round((100 * usage.ai_used) / usage.ai_allowance));
}

/** Share of storage used, 0-100. */
export function storageUsedPercent(
	usage: Pick<UsageSummary, 'storage_used' | 'storage_limit'>
): number {
	if (usage.storage_limit <= 0) return usage.storage_used > 0 ? 100 : 0;
	return Math.min(100, Math.round((100 * usage.storage_used) / usage.storage_limit));
}

/** "4.2 MB", "120 MB", "1.5 GB". */
export function formatBytes(bytes: number): string {
	const mb = bytes / (1024 * 1024);
	if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
	if (mb >= 10) return `${Math.round(mb)} MB`;
	return `${mb.toFixed(1)} MB`;
}

/** "AI credit: CHF 0.08 left", or undefined without usage data (demo, logged out). */
export function aiLeftLabel(user: Pick<User, 'usage'> | null | undefined): string | undefined {
	if (!user?.usage) return undefined;
	const left = Math.max(0, user.usage.ai_allowance - user.usage.ai_used);
	return m.ai_left_label({ amount: formatChf(left) });
}

export const planLabel = (plan: string | null | undefined) =>
	plan === 'pro' ? m.plan_pro() : m.plan_free();

/** How much the AI may search (and spend) to fill in a score. */
export const EFFORTS = ['quick', 'standard', 'detailed'] as const;
export type Effort = (typeof EFFORTS)[number];

type AiUser = Pick<User, 'usage' | 'role' | 'detailed_descriptions'> | null | undefined;

/** AI credit (µCHF) the account has left (Infinity when not metered). */
export function aiRemaining(user: AiUser): number {
	if (!user?.usage || user.role === 'admin') return Infinity;
	return Math.max(0, user.usage.ai_allowance - user.usage.ai_used);
}

/** Share of all the account's AI credit one run at ``effort`` takes, or undefined. */
export function effortPercent(user: AiUser, effort: Effort): number | undefined {
	const estimate = user?.usage?.ai_run_estimates?.[effort];
	const allowance = user?.usage?.ai_allowance ?? 0;
	if (!estimate || allowance <= 0 || user?.role === 'admin') return undefined;
	return (100 * estimate) / allowance;
}

/** Whether the account's plan includes ``effort`` (detailed is Pro only). */
export function effortAllowed(user: AiUser, effort: Effort): boolean {
	const allowed = user?.usage?.ai_efforts;
	return !allowed?.length || user?.role === 'admin' || allowed.includes(effort);
}

/** How many quick runs one run at ``effort`` costs, rounded (≥ 2), or undefined. */
export function effortMultiple(user: AiUser, effort: Effort): number | undefined {
	const estimates = user?.usage?.ai_run_estimates;
	const quick = estimates?.quick;
	const own = estimates?.[effort];
	if (!quick || !own || effort === 'quick') return undefined;
	const times = Math.round(own / quick);
	return times >= 2 ? times : undefined;
}

/** Whether the credit left covers a typical run at ``effort``. */
export function canAfford(user: AiUser, effort: Effort): boolean {
	const left = aiRemaining(user);
	const estimate = user?.usage?.ai_run_estimates?.[effort];
	return estimate ? left >= estimate : left > 0;
}

/**
 * The effort to offer first: detailed by preference, else standard on a paid
 * plan and quick on the free one, within what the plan includes, lowered to
 * what the tokens left still cover; null when not even a quick run fits.
 */
export function defaultEffort(user: AiUser): Effort | null {
	const wanted: Effort = user?.detailed_descriptions
		? 'detailed'
		: user?.role === 'admin' || user?.usage?.plan === 'pro'
			? 'standard'
			: 'quick';
	// Detailed preferred on a plan without it: standard instead.
	const preferred = effortAllowed(user, wanted) ? wanted : 'standard';
	for (let i = EFFORTS.indexOf(preferred); i >= 0; i--) {
		if (effortAllowed(user, EFFORTS[i]) && canAfford(user, EFFORTS[i])) return EFFORTS[i];
	}
	return null;
}

/** AI credit is counted in µCHF (millionths of a franc), like the backend. */
export const MICRO = 1_000_000;

/**
 * "CHF 2.50", "CHF 0.12", "CHF 0.007": two decimals, three below 10 centimes
 * so a single run's cost still shows; "< CHF 0.001" for less.
 */
export function formatChf(micro: number): string {
	const chf = micro / MICRO;
	if (chf > 0 && chf < 0.001) return '< CHF 0.001';
	return `CHF ${chf.toFixed(chf !== 0 && Math.abs(chf) < 0.1 ? 3 : 2)}`;
}

/** Francs typed in a form to µCHF; null for an empty field, NaN when invalid. */
export function microFromChf(value: string): number | null {
	const v = value.trim().replace(',', '.');
	if (v === '') return null;
	const chf = Number(v);
	return Number.isFinite(chf) ? Math.round(chf * MICRO) : NaN;
}

/** "200k", "1.5M", "850": token counts (admin usage) without a row of zeros. */
export function formatTokens(tokens: number): string {
	return new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
		.format(tokens)
		.toLowerCase()
		.replace('m', 'M')
		.replace('b', 'B');
}
