<!--
	@component
	The scores kept open in the reader, like browser tabs. Remembered in this
	browser; each score also remembers its own page, so switching back picks
	up where you left off.
-->
<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import { closeTab, openTab, parseTabs, type ReaderTab } from '#lib/viewer/tabs.js';
	import * as m from '#lib/paraglide/messages.js';

	let {
		currentId,
		current
	}: {
		/** The score shown now (from the URL). */
		currentId: number;
		/** Its details, or null when it no longer exists. */
		current: ReaderTab | null;
	} = $props();

	const KEY = 'reader.tabs';
	let tabs: ReaderTab[] = $state([]);
	let loaded = $state(false);
	// Until the saved tabs are read, show the current score's tab so the row
	// (which also names the score) doesn't appear empty, then jump.
	let shown = $derived(loaded ? tabs : current ? [current] : []);

	onMount(() => {
		try {
			tabs = parseTabs(localStorage.getItem(KEY));
		} catch {
			// Storage unavailable: tabs last for this visit only.
		}
		loaded = true;
	});

	function save(next: ReaderTab[]) {
		tabs = next;
		try {
			localStorage.setItem(KEY, JSON.stringify(next));
		} catch {
			// Not persisted.
		}
	}

	// Opening a score opens (or refreshes) its tab; a score that's gone loses it.
	$effect(() => {
		if (!loaded) return;
		const shown = current;
		const id = currentId;
		// Read the list untracked: this effect writes it.
		untrack(() => save(shown ? openTab(tabs, shown) : closeTab(tabs, id).tabs));
	});

	async function close(id: number) {
		const { tabs: rest, next } = closeTab(tabs, id);
		save(rest);
		if (id !== currentId) return;
		if (next) return goto(resolve('/reader/[id]', { id: String(next.id) }));
		// The last tab: forget the last score, then show the empty reader.
		try {
			await fetch('/reader?/close', {
				method: 'POST',
				body: new FormData(),
				headers: { 'x-sveltekit-action': 'true' }
			});
		} catch {
			// The reader button may reopen it; nothing worse.
		}
		await goto(resolve('/reader'));
	}
</script>

{#if shown.length}
	<!-- Like browser tabs: each takes up to 14rem and they shrink together as
	     more open (the active one stays readable); scrolls only past that. -->
	<nav
		aria-label={m.reader_tabs()}
		class="-mx-1 flex w-full min-w-0 items-end gap-0.5 overflow-x-auto px-1"
	>
		{#each shown as tab (tab.id)}
			{@const active = tab.id === currentId}
			<div
				class={[
					'group flex min-w-0 basis-56 items-center rounded-t-md border border-b-0 text-sm transition-colors',
					// Phones share the row evenly; wider screens keep the active one readable.
					active ? 'min-w-14 shrink sm:min-w-28 sm:shrink-[0.5]' : 'min-w-14 shrink',
					active
						? 'bg-card text-foreground shadow-card'
						: 'text-muted-foreground hover:bg-accent hover:text-accent-foreground border-transparent'
				]}
			>
				<a
					href={resolve('/reader/[id]', { id: String(tab.id) })}
					aria-current={active ? 'page' : undefined}
					title={`${tab.title} — ${tab.composer}`}
					class="min-w-0 flex-1 truncate py-2 pr-1 pl-2.5"
				>
					<span class={active ? 'font-semibold' : ''}>{tab.title}</span>
					{#if shown.length <= 3}
						<span class="text-muted-foreground hidden sm:inline">· {tab.composer}</span>
					{/if}
				</a>
				<button
					type="button"
					onclick={() => close(tab.id)}
					aria-label={m.tab_close({ title: tab.title })}
					title={m.tab_close({ title: tab.title })}
					class={[
						'hover:bg-muted mr-1 inline-flex size-6 shrink-0 items-center justify-center rounded-sm',
						// Narrow inactive tabs show their close button on hover, like a browser.
						!active &&
							shown.length > 4 &&
							'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
					]}
				>
					<X class="size-3.5" />
				</button>
			</div>
		{/each}
		<a
			href={resolve('/db-viewer')}
			aria-label={m.tab_open_another()}
			title={m.tab_open_another()}
			class="text-muted-foreground hover:bg-accent hover:text-accent-foreground mb-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-md"
		>
			<Plus class="size-4" />
		</a>
	</nav>
{/if}
