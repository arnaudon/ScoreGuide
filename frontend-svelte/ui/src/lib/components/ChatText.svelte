<script lang="ts">
	// An assistant's answer: models write **bold** and *italic* whatever the
	// prompt says, so render those (and links) instead of showing asterisks.
	// Never HTML: everything is text runs.
	import { inline } from '#lib/description.js';

	let { text, class: className = '' }: { text: string; class?: string } = $props();
	let parts = $derived(inline(text ?? ''));
</script>

<p class="whitespace-pre-wrap {className}">
	{#each parts as part, i (i)}{#if part.href}<a
				href={part.href}
				target="_blank"
				rel="external noopener noreferrer"
				class="text-primary break-all hover:underline"
			>
				{part.text}
			</a>{:else if part.strong}<strong class="font-semibold">
				{part.text}
			</strong>{:else if part.em}<em>{part.text}</em>{:else}{part.text}{/if}{/each}
</p>
