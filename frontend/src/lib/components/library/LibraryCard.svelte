<script lang="ts">
	import { resolve } from '$app/paths';
	import InfoIcon from '@lucide/svelte/icons/info';
	import { Button } from '#lib/components/ui/button/index.js';
	import ScoreThumb from './ScoreThumb.svelte';
	import FavoriteButton from './FavoriteButton.svelte';
	import { composerName } from '#lib/library.js';
	import { periodLabel } from '#lib/imslp.js';
	import { formLabel, genreLabel, keyLabel } from '#lib/metadata.js';
	import type { Score } from '#lib/types.js';
	import * as m from '#lib/paraglide/messages.js';

	/** One score of the library: opens the reader; the buttons star it or show its details. */
	let {
		score,
		canEdit = true,
		showComposer = true,
		onDetails,
		onFavorite
	}: {
		score: Score;
		canEdit?: boolean;
		/** Off under a composer heading, which already names them. */
		showComposer?: boolean;
		onDetails: (id: number) => void;
		onFavorite: (id: number, value: boolean) => void;
	} = $props();

	const badges = $derived([
		...new Set(
			[
				score.collection ? m.label_collection() : '',
				score.period ? periodLabel(score.period) : '',
				score.form ? formLabel(score.form) : score.genre ? genreLabel(score.genre) : '',
				score.key ? keyLabel(score.key) : '',
				score.instrumentation ?? ''
			].filter(Boolean)
		)
	]);
</script>

<!-- Compact: title, one line of tags, then the year and plays on one line. -->
<article
	class="bg-card shadow-card hover:border-primary/40 focus-within:ring-ring group relative flex h-full gap-2.5 rounded-lg border p-2.5 transition-colors focus-within:ring-2"
>
	<ScoreThumb scoreId={score.id} hasPdf={!!score.pdf_path} class="w-12 self-start" />
	<div class="flex min-w-0 flex-1 flex-col gap-1">
		{#if showComposer}
			<span class="text-muted-foreground truncate text-xs font-medium tracking-wide uppercase">
				{composerName(score.composer)}
			</span>
		{/if}
		<a
			href={resolve('/reader/[id]', { id: String(score.id) })}
			title={score.title}
			class="text-fancy-title text-foreground group-hover:text-primary line-clamp-2 leading-snug font-semibold after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
		>
			{score.title}
		</a>
		{#if badges.length}
			<!-- One line: tags that don't fit wrap out of sight (all are in the details). -->
			<div class="flex h-4 flex-wrap gap-1 overflow-hidden" title={badges.join(' · ')}>
				{#each badges as badge (badge)}
					<span
						class="bg-muted text-muted-foreground max-w-full truncate rounded px-1.5 py-0.5 text-[11px] leading-none"
					>
						{badge}
					</span>
				{/each}
			</div>
		{/if}
		<span class="text-muted-foreground mt-auto truncate text-xs">
			{[
				score.year ? String(score.year) : '',
				score.number_of_plays
					? m.home_played_times({ count: score.number_of_plays })
					: m.home_never_played()
			]
				.filter(Boolean)
				.join(' · ')}
		</span>
	</div>
	<!-- Above the stretched link, so they don't open the reader. -->
	<div class="relative z-10 -my-1 -mr-1 flex flex-col">
		{#if canEdit}
			<FavoriteButton
				favorite={!!score.favorite}
				onToggle={(value: boolean) => onFavorite(score.id, value)}
			/>
		{/if}
		<Button
			variant="ghost"
			size="icon"
			class="size-8"
			aria-label={m.view_details()}
			title={m.view_details()}
			onclick={() => onDetails(score.id)}
		>
			<InfoIcon class="text-muted-foreground size-4" />
		</Button>
	</div>
</article>
