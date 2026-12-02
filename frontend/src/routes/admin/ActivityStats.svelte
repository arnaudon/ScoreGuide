<script lang="ts">
	/** Growth at a glance: accounts, active accounts and weekly numbers (anonymous counts). */
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { fillDays, percentChange, sumDays, weekly } from '#lib/activity.js';
	import type { StatsSummary } from '#lib/types.js';
	import LineChart from './LineChart.svelte';

	let { summary }: { summary: StatsSummary } = $props();

	let days = $derived(fillDays(summary.days, summary.today));
	let new30 = $derived(sumDays(days, 'new_users', 30));
	let newBefore = $derived(sumDays(days, 'new_users', 30, 30));
	let change = $derived(days.length > 30 ? percentChange(new30, newBefore) : '');
	let weeks = $derived(weekly(days));

	function formatDay(day: string): string {
		return new Date(`${day}T00:00:00Z`).toLocaleDateString(getLocale(), {
			day: 'numeric',
			month: 'short',
			timeZone: 'UTC'
		});
	}
</script>

{#snippet tile(label: string, value: number, detail: string)}
	<div class="rounded-md border p-3">
		<div class="text-muted-foreground text-xs">{label}</div>
		<div class="text-2xl font-semibold tabular-nums">{value}</div>
		{#if detail}<div class="text-muted-foreground text-xs">{detail}</div>{/if}
	</div>
{/snippet}

<div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
	{@render tile(
		m.admin_stat_accounts(),
		summary.total_users,
		days.length ? m.admin_stat_new({ count: new30 }) : ''
	)}
	{@render tile(
		m.admin_stat_active_7d(),
		summary.active_7d,
		m.admin_stat_active_today({ count: summary.active_today })
	)}
	{@render tile(
		m.admin_stat_active_30d(),
		summary.active_30d,
		days.length ? m.admin_stat_scores_30d({ count: sumDays(days, 'scores_added', 30) }) : ''
	)}
	{@render tile(m.admin_stat_demo_30d(), sumDays(days, 'demo_visits', 30), '')}
</div>
{#if change}
	<p class="text-muted-foreground mt-2 text-sm">
		{m.admin_stat_new({ count: new30 })} · {m.admin_stat_vs_before({ change })}
	</p>
{/if}

{#if days.length}
	<div class="mt-4 grid gap-4 md:grid-cols-2">
		<LineChart
			title={m.admin_stat_accounts()}
			points={days.map((d) => ({ day: d.day, value: d.total_users }))}
			{formatDay}
		/>
		<LineChart
			title={m.admin_stat_active_7d()}
			points={days.map((d) => ({ day: d.day, value: d.active_7d }))}
			{formatDay}
		/>
	</div>
	<details class="mt-3">
		<summary class="cursor-pointer text-sm font-medium">{m.admin_stats_table()}</summary>
		<div class="mt-2 overflow-x-auto">
			<Table.Root>
				<Table.Header>
					<Table.Row>
						<Table.Head>{m.admin_stats_week()}</Table.Head>
						<Table.Head class="text-right">{m.admin_stat_accounts()}</Table.Head>
						<Table.Head class="text-right">{m.admin_stats_new_accounts()}</Table.Head>
						<Table.Head class="text-right">{m.admin_stat_active_7d()}</Table.Head>
						<Table.Head class="text-right">{m.admin_stats_scores()}</Table.Head>
						<Table.Head class="text-right">{m.admin_stats_demo()}</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each weeks as w (w.week)}
						<Table.Row>
							<Table.Cell>{formatDay(w.week)}</Table.Cell>
							<Table.Cell class="text-right tabular-nums">{w.total_users}</Table.Cell>
							<Table.Cell class="text-right tabular-nums">{w.new_users}</Table.Cell>
							<Table.Cell class="text-right tabular-nums">{w.active_7d}</Table.Cell>
							<Table.Cell class="text-right tabular-nums">{w.scores_added}</Table.Cell>
							<Table.Cell class="text-right tabular-nums">{w.demo_visits}</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>
	</details>
{:else}
	<p class="text-muted-foreground mt-3 text-sm">{m.admin_stats_none()}</p>
{/if}
