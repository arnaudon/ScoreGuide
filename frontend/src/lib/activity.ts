/** Growth figures for the admin page, from the anonymous daily counts. */
import type { DailyStats } from './types.js';

type Counter = 'active_users' | 'new_users' | 'demo_visits' | 'scores_added';

const DAY_MS = 24 * 60 * 60 * 1000;

/** `day` (YYYY-MM-DD, UTC) moved by `n` days. */
export function addDays(day: string, n: number): string {
	return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/**
 * One entry per day from the first row to `today`. A day without a row had no
 * events: its counters are 0 and its snapshots (accounts, active) carry over.
 */
export function fillDays(rows: DailyStats[], today: string): DailyStats[] {
	if (!rows.length) return [];
	const byDay = new Map(rows.map((r) => [r.day, r]));
	const days: DailyStats[] = [];
	let last = rows[0];
	for (let day = rows[0].day; day <= today; day = addDays(day, 1)) {
		const row = byDay.get(day);
		if (row) last = row;
		days.push(
			row ?? {
				...last,
				day,
				active_users: 0,
				new_users: 0,
				demo_visits: 0,
				scores_added: 0
			}
		);
	}
	return days;
}

/** Sum of `counter` over the `n` days ending `endsBefore` days before the last day. */
export function sumDays(days: DailyStats[], counter: Counter, n: number, endsBefore = 0): number {
	const end = days.length - endsBefore;
	return days.slice(Math.max(0, end - n), Math.max(0, end)).reduce((t, d) => t + d[counter], 0);
}

/** A change as a signed percentage ("+50 %"), or "" when there is nothing to compare with. */
export function percentChange(now: number, before: number): string {
	if (before <= 0) return '';
	const pct = Math.round(((now - before) / before) * 100);
	return `${pct > 0 ? '+' : ''}${pct} %`;
}

export interface WeekRow {
	/** Monday of the week (YYYY-MM-DD). */
	week: string;
	new_users: number;
	scores_added: number;
	demo_visits: number;
	/** At the end of the week (or today). */
	total_users: number;
	active_7d: number;
}

/** Filled days grouped by week (Monday first), newest week first. */
export function weekly(days: DailyStats[]): WeekRow[] {
	const weeks = new Map<string, WeekRow>();
	for (const d of days) {
		const weekday = (new Date(`${d.day}T00:00:00Z`).getUTCDay() + 6) % 7;
		const week = addDays(d.day, -weekday);
		const row = weeks.get(week) ?? {
			week,
			new_users: 0,
			scores_added: 0,
			demo_visits: 0,
			total_users: 0,
			active_7d: 0
		};
		row.new_users += d.new_users;
		row.scores_added += d.scores_added;
		row.demo_visits += d.demo_visits;
		row.total_users = d.total_users;
		row.active_7d = d.active_7d;
		weeks.set(week, row);
	}
	return [...weeks.values()].reverse();
}
