import { deserialize } from '$app/forms';
import { invalidateAll } from '$app/navigation';
import { SvelteMap } from 'svelte/reactivity';
import type { Effort } from '#lib/usage.js';

export type CompletionRun = { state: 'running' | 'done' | 'failed'; error?: string };

/** The AI runs started right after adding a score, by score id. */
export const completions = new SvelteMap<number, CompletionRun>();

/**
 * Fills in a score that was just added, without making the user wait for it: a
 * run can take minutes. It goes on when the user opens another page, and the
 * page data reloads when it ends.
 */
export async function completeInBackground(scoreId: number, effort: Effort): Promise<void> {
	completions.set(scoreId, { state: 'running' });
	const body = new FormData();
	body.set('id', String(scoreId));
	body.set('effort', effort);
	let run: CompletionRun = { state: 'failed' };
	try {
		const res = await fetch('/db-viewer?/recomplete', {
			method: 'POST',
			headers: { accept: 'application/json', 'x-sveltekit-action': 'true' },
			body
		});
		const result = deserialize(await res.text());
		if (result.type === 'success') run = { state: 'done' };
		else if (result.type === 'failure')
			run = { state: 'failed', error: result.data?.error as string | undefined };
	} catch (error) {
		console.error('Background completion failed:', error);
	}
	completions.set(scoreId, run);
	await invalidateAll();
}
