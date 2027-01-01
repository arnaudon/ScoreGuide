<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { invalidateAll } from '$app/navigation';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import ScoreDetails from '#lib/components/ScoreDetails.svelte';
	import TrashIcon from '@lucide/svelte/icons/trash-2';
	import SparklesIcon from '@lucide/svelte/icons/sparkles';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import BookOpenIcon from '@lucide/svelte/icons/book-open';
	import { aiLeftLabel, defaultEffort } from '#lib/usage.js';
	import AiEffortSelect from '#lib/components/AiEffortSelect.svelte';
	import AiBadge from '#lib/components/ai/AiBadge.svelte';
	import type { Score, User } from '#lib/types.js';
	import * as m from '#lib/paraglide/messages.js';

	/**
	 * The library score card: details plus delete / rerun the AI / edit / open.
	 * Shared by the library, the reader and the home page so they all show the
	 * same thing. The actions live on the library route (/db-viewer).
	 */
	let {
		score,
		open = $bindable(false),
		user = undefined,
		showOpen = true,
		onEdit,
		onDeleted
	}: {
		score: Score | null | undefined;
		open?: boolean;
		user?: Pick<User, 'usage' | 'role' | 'detailed_descriptions'> | null;
		/** Show the "open the score" button (not needed inside the reader). */
		showOpen?: boolean;
		onEdit: () => void;
		onDeleted?: () => void;
	} = $props();

	let recompleting = $state(false);
	let recompleteError = $state<string | null>(null);
	let deleteError = $state<string | null>(null);
	let aiLeft = $derived(aiLeftLabel(user));
	// Not even a quick run fits in the tokens left.
	let aiPossible = $derived(defaultEffort(user) !== null);

	$effect(() => {
		void score?.id;
		recompleteError = null;
		deleteError = null;
	});

	// A run started before a reload (or in another tab) is still going on the
	// server: show it, and refresh the card when it ends.
	const POLL_MS = 4000;
	let remoteRunning = $state(false);
	let busy = $derived(recompleting || remoteRunning);
	$effect(() => {
		const id = score?.id;
		remoteRunning = false;
		if (!open || !id || page.data.isDemo) return;
		let stopped = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const check = async () => {
			let running: boolean;
			try {
				const res = await fetch(`/api/scores/${id}/completion`);
				running = ((await res.json()) as { running?: boolean }).running === true;
			} catch {
				running = false;
			}
			if (stopped) return;
			const finished = remoteRunning && !running;
			remoteRunning = running;
			if (finished) await invalidateAll();
			else if (running) timer = setTimeout(check, POLL_MS);
		};
		check();
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	});
</script>

<Dialog.Root bind:open>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title class="text-fancy-title text-2xl">
				{score?.title || m.score_details()}
			</Dialog.Title>
			<Dialog.Description>{score?.composer || m.score_details_desc()}</Dialog.Description>
		</Dialog.Header>
		{#if score}
			<ScoreDetails {score} />

			<!-- The forms are empty: their buttons sit in the action row below
			     and point at them with the form attribute. -->
			<form
				id="recomplete-form"
				method="POST"
				action="/db-viewer?/recomplete"
				hidden
				use:enhance={() => {
					recompleting = true;
					recompleteError = null;
					return async ({ result }) => {
						recompleting = false;
						if (result.type === 'success') {
							await invalidateAll();
						} else if (result.type === 'failure') {
							recompleteError = (result.data?.error as string) || m.failed_to_complete_score();
						} else if (result.type === 'error') {
							recompleteError = m.failed_to_complete_score();
						}
					};
				}}
			>
				<input type="hidden" name="id" value={score.id} />
			</form>
			<form
				id="delete-form"
				method="POST"
				action="/db-viewer?/delete"
				hidden
				use:enhance={() => {
					deleteError = null;
					return async ({ result }) => {
						// Shown inside the dialog: a page banner would be hidden behind it.
						if (result.type === 'success') {
							open = false;
							onDeleted?.();
							await invalidateAll();
						} else if (result.type === 'failure') {
							deleteError = (result.data?.error as string) || m.err_delete_score();
						} else if (result.type === 'error') {
							deleteError = m.err_delete_score();
						}
					};
				}}
			>
				<input type="hidden" name="id" value={score.id} />
			</form>

			<!-- Stays at the bottom of the dialog while a long description scrolls.
			     The negative offsets match the dialog's padding: sticky stops at the
			     padding, so bottom-0 would lift the bar over the details above. -->
			<div
				class="border-border bg-background sticky -bottom-4 -mx-4 -mb-4 flex flex-col gap-3 border-t px-4 pt-3 pb-4 sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:px-6 sm:pb-6"
			>
				{#if recompleteError}
					<p role="alert" class="text-destructive text-sm font-medium">{recompleteError}</p>
				{/if}
				{#if deleteError}
					<p role="alert" class="text-destructive text-sm font-medium">{deleteError}</p>
				{/if}
				<!-- The AI rerun next to its effort, the other actions on their own row. -->
				{#if !page.data.isDemo}
					<div class="flex flex-wrap items-start justify-end gap-2">
						<div
							class="text-muted-foreground flex w-full min-w-0 flex-col gap-1 text-xs sm:w-auto sm:flex-1"
						>
							<AiEffortSelect id="recomplete-effort" form="recomplete-form" {user} />
							{#if aiLeft}<span>{aiLeft}</span>{/if}
						</div>
						<Button
							type="submit"
							form="recomplete-form"
							variant="outline"
							disabled={busy || !aiPossible}
							title={aiLeft}
						>
							<SparklesIcon />{busy ? m.running_agent() : m.rerun_complete_agent()}
							<AiBadge class="ml-1" />
						</Button>
					</div>
				{/if}
				<div class="flex flex-wrap items-center gap-2">
					{#if !page.data.isDemo}
						<Button
							type="submit"
							form="delete-form"
							variant="ghost"
							size="icon"
							class="text-destructive hover:bg-destructive/10 hover:text-destructive"
							aria-label={m.delete_score()}
							title={m.delete_score()}
						>
							<TrashIcon />
						</Button>
					{/if}
					<span class="flex-1"></span>
					{#if !page.data.isDemo}
						<Button
							variant="outline"
							onclick={() => {
								open = false;
								onEdit();
							}}
						>
							<PencilIcon />{m.edit_score()}
						</Button>
					{/if}
					{#if showOpen}
						<Button href={resolve('/reader/[id]', { id: String(score.id) })}>
							<BookOpenIcon />{m.view_pdf()}
						</Button>
					{/if}
				</div>
			</div>
		{/if}
	</Dialog.Content>
</Dialog.Root>
