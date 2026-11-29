import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies }) => {
	const token = cookies.get('access_token');
	if (!token) {
		redirect(303, '/login');
	}

	const lastScoreId = cookies.get('last_score_id');

	// Only numeric ids — the cookie is client-controlled, so don't let it
	// inject path segments into the redirect target.
	if (lastScoreId && /^\d+$/.test(lastScoreId)) {
		redirect(303, `/reader/${lastScoreId}`);
	}

	return {};
};

export const actions: Actions = {
	/** The last tab was closed: the reader opens empty next time. */
	close: async ({ cookies }) => {
		cookies.delete('last_score_id', { path: '/' });
		return {};
	}
};
