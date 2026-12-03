import { describe, expect, it } from 'vitest';
import { addDays, fillDays, percentChange, sumDays, weekly } from './activity.js';
import type { DailyStats } from './types.js';

function row(day: string, values: Partial<DailyStats> = {}): DailyStats {
	return {
		day,
		active_users: 0,
		new_users: 0,
		demo_visits: 0,
		scores_added: 0,
		total_users: 0,
		active_7d: 0,
		active_30d: 0,
		...values
	};
}

describe('activity', () => {
	it('moves days across months', () => {
		expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
		expect(addDays('2026-12-01', -1)).toBe('2026-11-30');
	});

	it('fills missing days, carrying snapshots and zeroing counters', () => {
		const days = fillDays(
			[row('2026-11-29', { new_users: 2, total_users: 5, active_7d: 3 }), row('2026-12-01')],
			'2026-12-02'
		);
		expect(days.map((d) => d.day)).toEqual([
			'2026-11-29',
			'2026-11-30',
			'2026-12-01',
			'2026-12-02'
		]);
		expect(days[1]).toMatchObject({ new_users: 0, total_users: 5, active_7d: 3 });
		expect(days[3].total_users).toBe(0); // carried from the 1 Dec row
		expect(fillDays([], '2026-12-02')).toEqual([]);
	});

	it('sums a window and an earlier window', () => {
		const days = [1, 2, 3, 4].map((n, i) => row(addDays('2026-12-01', i), { new_users: n }));
		expect(sumDays(days, 'new_users', 2)).toBe(7);
		expect(sumDays(days, 'new_users', 2, 2)).toBe(3);
		expect(sumDays(days, 'new_users', 30, 30)).toBe(0);
	});

	it('formats a change', () => {
		expect(percentChange(3, 2)).toBe('+50 %');
		expect(percentChange(1, 2)).toBe('-50 %');
		expect(percentChange(2, 2)).toBe('0 %');
		expect(percentChange(2, 0)).toBe('');
	});

	it('groups by week, newest first', () => {
		const days = fillDays(
			[
				row('2026-11-29', { new_users: 1, total_users: 1 }), // a Sunday
				row('2026-11-30', { new_users: 2, total_users: 3, active_7d: 2 }), // Monday
				row('2026-12-02', { scores_added: 4, total_users: 3, active_7d: 3 })
			],
			'2026-12-03'
		);
		expect(weekly(days)).toEqual([
			{
				week: '2026-11-30',
				new_users: 2,
				scores_added: 4,
				demo_visits: 0,
				total_users: 3,
				active_7d: 3
			},
			{
				week: '2026-11-23',
				new_users: 1,
				scores_added: 0,
				demo_visits: 0,
				total_users: 1,
				active_7d: 0
			}
		]);
	});
});
