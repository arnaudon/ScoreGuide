import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import ActivityStats from './ActivityStats.svelte';
import { addDays } from '#lib/activity.js';
import type { DailyStats, StatsSummary } from '#lib/types.js';

const TODAY = '2026-12-02';

function day(n: number, values: Partial<DailyStats>): DailyStats {
	return {
		day: addDays(TODAY, -n),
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

function summary(days: DailyStats[]): StatsSummary {
	return { today: TODAY, total_users: 7, active_today: 1, active_7d: 2, active_30d: 3, days };
}

describe('ActivityStats.svelte', () => {
	it('says when there is nothing counted yet', async () => {
		render(ActivityStats, { summary: summary([]) });
		await expect.element(page.getByText('No data yet', { exact: false })).toBeInTheDocument();
		await expect.element(page.getByRole('img')).not.toBeInTheDocument();
	});

	it('shows the figures, the growth and a weekly table', async () => {
		render(ActivityStats, {
			summary: summary([
				day(40, { new_users: 2, total_users: 3 }),
				day(5, { new_users: 3, total_users: 6, demo_visits: 4, active_7d: 2 }),
				day(0, { new_users: 1, total_users: 7, scores_added: 5, active_7d: 2 })
			])
		});
		await expect.element(page.getByText('+4 in 30 days', { exact: true })).toBeInTheDocument();
		await expect.element(page.getByText(/vs the 30 days before/)).toHaveTextContent('+100 %');
		await expect.element(page.getByText('5 scores added')).toBeInTheDocument();
		await expect.element(page.getByRole('img', { name: 'Accounts' })).toBeInTheDocument();
		await expect
			.element(page.getByRole('img', { name: 'Active in the last 7 days' }))
			.toBeInTheDocument();
		await page.getByText('Weekly numbers').click();
		await expect.element(page.getByRole('cell', { name: '5', exact: true })).toBeInTheDocument();
	});
});
