import { describe, expect, it, vi } from 'vitest';
import { handleBodyLimit, UPLOAD_BODY_LIMIT } from './bodyLimit.js';

function run(path: string, size: number | null, token?: string, userOk = true) {
	const url = new URL(path, 'http://localhost');
	const headers = new Headers();
	if (size !== null) headers.set('content-length', String(size));
	const fetch = vi.fn().mockResolvedValue(new Response(null, { status: userOk ? 200 : 401 }));
	const event = {
		url,
		cookies: { get: () => token },
		request: { method: 'POST', headers, body: {} },
		fetch
	};
	const resolve = vi.fn().mockResolvedValue(new Response('ok'));
	return handleBodyLimit({ event, resolve } as never);
}

describe('handleBodyLimit', () => {
	it('keeps anonymous requests small', async () => {
		await expect(run('/login?/login', 500)).resolves.toBeDefined();
		await expect(run('/login?/login', 2_000_000)).rejects.toMatchObject({ status: 413 });
		await expect(run('/db-viewer?/upload', 2_000_000)).rejects.toMatchObject({ status: 413 });
		await expect(run('/login?/login', null)).rejects.toMatchObject({ status: 411 });
	});

	it('allows uploads for a session the backend accepts', async () => {
		const size = UPLOAD_BODY_LIMIT - 1;
		await expect(run('/db-viewer?/upload', size, 't')).resolves.toBeDefined();
		await expect(run('/db-viewer?/add_imslp', size, 't')).resolves.toBeDefined();
		await expect(run('/db-viewer?/upload', size, 'fake', false)).rejects.toMatchObject({
			status: 401
		});
		await expect(run('/db-viewer?/delete', size, 't')).rejects.toMatchObject({ status: 413 });
		await expect(run('/home?/ask', size, 't')).rejects.toMatchObject({ status: 413 });
		await expect(run('/home?/ask', 5_000_000, 't')).resolves.toBeDefined();
	});
});
