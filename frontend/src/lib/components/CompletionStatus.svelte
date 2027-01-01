<script lang="ts">
	import { completions } from '#lib/stores/completion.svelte.js';
	import * as m from '#lib/paraglide/messages.js';

	/** What the AI run started when `scoreId` was added is doing; nothing without one. */
	let { scoreId }: { scoreId: number | null | undefined } = $props();

	const run = $derived(scoreId == null ? undefined : completions.get(scoreId));
</script>

{#if run}
	<p role="status" class="text-muted-foreground mt-1 text-sm">
		{#if run.state === 'running'}
			{m.added_ai_running()}
		{:else if run.state === 'done'}
			{m.added_ai_done()}
		{:else}
			{m.score_completion_failed()}
			{#if run.error}({run.error}){/if}
		{/if}
	</p>
{/if}
