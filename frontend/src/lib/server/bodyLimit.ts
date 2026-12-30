import { error } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { apiFetch } from './fetchApi.js';

/**
 * Request size limits, checked before anything reads the body. adapter-node's
 * BODY_SIZE_LIMIT has to be large enough for a PDF upload, so without this every
 * form (the login page too) would buffer that much before checking who asks.
 * Caddy caps the same sizes in front (caddy/Caddyfile).
 */
export const DEFAULT_BODY_LIMIT = 1_000_000;
/** The chat forms carry the conversation so far. */
export const CHAT_BODY_LIMIT = 8_000_000;
/** A MAX_PDF_MB (50) upload plus form overhead: signed-in users only. */
export const UPLOAD_BODY_LIMIT = 60 * 1024 * 1024;

const CHAT_PATHS = new Set(['/home', '/success', '/db-viewer']);
const UPLOAD_PATH = '/db-viewer';
const UPLOAD_ACTIONS = ['/upload', '/add_imslp'];

export const handleBodyLimit: Handle = async ({ event, resolve }) => {
	const { request, url, cookies } = event;
	if (request.method === 'GET' || request.method === 'HEAD' || !request.body) {
		return resolve(event);
	}
	// Browsers always declare the size of a form; Node enforces what is declared.
	const declared = request.headers.get('content-length');
	if (declared === null) error(411, 'Length Required');
	const size = Number(declared);

	const token = cookies.get('access_token');
	// The path as routed: without the `__data.json` suffix or a trailing slash.
	const path = url.pathname.replace(/(.)\/$/, '$1');
	let limit = DEFAULT_BODY_LIMIT;
	if (token && CHAT_PATHS.has(path)) limit = CHAT_BODY_LIMIT;
	if (token && path === UPLOAD_PATH && UPLOAD_ACTIONS.some((a) => url.searchParams.has(a))) {
		limit = UPLOAD_BODY_LIMIT;
	}
	if (size > limit) error(413, 'Payload Too Large');

	// A cookie proves nothing by itself: ask the backend before buffering an upload.
	if (size > CHAT_BODY_LIMIT) {
		const res = await apiFetch(event.fetch, token as string)('/user');
		if (!res.ok) error(401, 'Unauthorized');
	}
	return resolve(event);
};
