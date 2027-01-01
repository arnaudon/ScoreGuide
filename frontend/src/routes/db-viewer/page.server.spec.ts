import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { isRedirect, isActionFailure } from '@sveltejs/kit';
import { load, actions } from './+page.server.js';
import { makeCookies, makeFetch, fakeRequest, jsonResponse, event } from '../test-helpers.js';
import * as m from '#lib/paraglide/messages.js';

const USER = { id: 1, username: 'alice' };
const SCORE = { id: 11, title: 'Sonata', composer: 'Beethoven' };
const IMSLP_SCORE = {
	id: 42,
	title: 'X',
	composer: 'Y',
	instrumentation: 'piano',
	style: 'Romantic',
	period: '',
	year: '1850',
	key: 'C'
};

function pdfFile(name = 'test.pdf') {
	return new File(['%PDF-1.4'], name, { type: 'application/pdf' });
}

describe('db-viewer load', () => {
	let errSpy: ReturnType<typeof vi.spyOn>;
	beforeEach(() => {
		errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
	});
	afterEach(() => errSpy.mockRestore());

	it('redirects to /login when no token', async () => {
		await expect(load(event({ cookies: makeCookies(), fetch: vi.fn() }))).rejects.toSatisfy(
			(t: unknown) => isRedirect(t) && t.location === '/login'
		);
	});

	it('clears the cookie and redirects when /user is unauthorized', async () => {
		const fetch = vi.fn(async (url: string) =>
			url.includes('/user') ? new Response(null, { status: 401 }) : jsonResponse([])
		);
		const cookies = makeCookies({ access_token: 'tok' });
		await expect(load(event({ cookies, fetch }))).rejects.toSatisfy(
			(t: unknown) => isRedirect(t) && t.location === '/login'
		);
		expect(cookies.delete).toHaveBeenCalledWith('access_token', expect.any(Object));
	});

	it('returns { user, scores } on happy path', async () => {
		const fetch = vi.fn(async (url: string) =>
			url.includes('/user') ? jsonResponse(USER) : jsonResponse([SCORE])
		);
		const result = await load(event({ cookies: makeCookies({ access_token: 'tok' }), fetch }));
		expect(result).toEqual({ user: USER, scores: [SCORE] });
	});

	it('returns empty scores when /scores returns non-OK', async () => {
		const fetch = vi.fn(async (url: string) =>
			url.includes('/user') ? jsonResponse(USER) : new Response(null, { status: 500 })
		);
		const result = await load(event({ cookies: makeCookies({ access_token: 'tok' }), fetch }));
		expect(result).toEqual({ user: USER, scores: [] });
	});
});

describe('upload action', () => {
	it('fails 401 when not authenticated', async () => {
		const result = await actions.upload(
			event({
				request: fakeRequest({ title: 't', composer: 'c', file: pdfFile() }),
				cookies: makeCookies(),
				fetch: vi.fn()
			})
		);
		expect(result).toMatchObject({ status: 401 });
	});

	it('fails 400 when title is missing', async () => {
		const result = await actions.upload(
			event({
				request: fakeRequest({ composer: 'c', file: pdfFile() }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch: vi.fn()
			})
		);
		expect(result).toMatchObject({ status: 400, data: { error: 'Missing required fields' } });
	});

	it('uploads PDF, saves the score, then completes it via the agent', async () => {
		const fetch = makeFetch()
			.mockResolvedValueOnce(jsonResponse({ file_id: 'final.pdf' })) // POST /pdf
			.mockResolvedValueOnce(jsonResponse({ id: 1 })) // POST /scores
			.mockResolvedValueOnce(jsonResponse({ id: 1, title: 't', year: 1850 })); // POST /complete_score
		const result = await actions.upload(
			event({
				request: fakeRequest({ title: 't', composer: 'c', file: pdfFile() }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		expect(result).toEqual({ success: true, scoreAdded: true, completionFailed: false });
		// 2nd call is POST /scores with `source: 'manual'` + pdf_path
		const scoreBody = JSON.parse(fetch.mock.calls[1][1]!.body as string);
		expect(scoreBody).toMatchObject({ pdf_path: 'final.pdf', source: 'manual' });
		// 3rd call completes that stored score by id (the backend saves the result)
		expect(fetch.mock.calls[2][0]).toContain('/complete_score');
		expect(JSON.parse(fetch.mock.calls[2][1]!.body as string)).toEqual({ score_id: 1 });
	});

	it('skips the agent when the user chose no AI', async () => {
		const fetch = makeFetch()
			.mockResolvedValueOnce(jsonResponse({ file_id: 'final.pdf' })) // POST /pdf
			.mockResolvedValueOnce(jsonResponse({ id: 1 })); // POST /scores
		const result = await actions.upload(
			event({
				request: fakeRequest({ title: 't', composer: 'c', file: pdfFile(), effort: 'none' }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		expect(result).toEqual({ success: true, scoreAdded: true, aiSkipped: true });
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	it('completes at the chosen effort', async () => {
		const fetch = makeFetch()
			.mockResolvedValueOnce(jsonResponse({ file_id: 'final.pdf' }))
			.mockResolvedValueOnce(jsonResponse({ id: 1 }))
			.mockResolvedValueOnce(jsonResponse({ id: 1 }));
		await actions.upload(
			event({
				request: fakeRequest({ title: 't', composer: 'c', file: pdfFile(), effort: 'quick' }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		expect(JSON.parse(fetch.mock.calls[2][1]!.body as string)).toEqual({
			score_id: 1,
			effort: 'quick'
		});
	});

	it('still saves the score with user data when the agent fails', async () => {
		const fetch = makeFetch()
			.mockResolvedValueOnce(jsonResponse({ file_id: 'final.pdf' })) // POST /pdf
			.mockResolvedValueOnce(jsonResponse({ id: 1 })) // POST /scores
			.mockResolvedValueOnce(new Response(null, { status: 500 })); // POST /complete_score
		const result = await actions.upload(
			event({
				request: fakeRequest({ title: 't', composer: 'c', file: pdfFile() }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		expect(result).toEqual({ success: true, scoreAdded: true, completionFailed: true });
		const scoreBody = JSON.parse(fetch.mock.calls[1][1]!.body as string);
		expect(scoreBody).toEqual({
			title: 't',
			composer: 'c',
			pdf_path: 'final.pdf',
			source: 'manual'
		});
	});

	it('fails when saving the score fails (and does not call the agent)', async () => {
		const fetch = makeFetch()
			.mockResolvedValueOnce(jsonResponse({ file_id: 'final.pdf' })) // POST /pdf
			.mockResolvedValueOnce(jsonResponse({ detail: 'Your library is full' }, 403)); // POST /scores
		const result = await actions.upload(
			event({
				request: fakeRequest({ title: 't', composer: 'c', file: pdfFile() }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		expect(result).toMatchObject({ status: 403, data: { error: 'Failed to save score' } });
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	it('fails when /pdf upload returns non-OK', async () => {
		const fetch = makeFetch().mockResolvedValueOnce(new Response(null, { status: 500 }));
		const result = await actions.upload(
			event({
				request: fakeRequest({ title: 't', composer: 'c', file: pdfFile() }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		expect(isActionFailure(result)).toBe(true);
		expect(result).toMatchObject({ status: 500, data: { error: 'Failed to upload PDF' } });
	});
});

describe('ask_agent action', () => {
	let errSpy: ReturnType<typeof vi.spyOn>;
	beforeEach(() => {
		errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
	});
	afterEach(() => errSpy.mockRestore());

	it('fails 400 when no question', async () => {
		const result = await actions.ask_agent(
			event({
				request: fakeRequest({}),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch: vi.fn()
			})
		);
		expect(result).toMatchObject({ status: 400 });
	});

	it('returns agent response + filtered IMSLP scores on happy path', async () => {
		const fetch = makeFetch()
			.mockResolvedValueOnce(jsonResponse([])) // GET /scores
			.mockResolvedValueOnce(jsonResponse({ response: { score_ids: [42], response: 'found' } })) // POST /imslp_agent
			.mockResolvedValueOnce(jsonResponse([IMSLP_SCORE])); // GET /imslp/scores_by_ids
		const result = await actions.ask_agent(
			event({
				request: fakeRequest({ question: 'find piano works' }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		expect(result).toMatchObject({
			success: true,
			question: 'find piano works',
			agent_results: { response: 'found', scores: [IMSLP_SCORE] }
		});
	});

	it('returns the conversation for the next question, kept when a run fails', async () => {
		const ask = (answer: object) =>
			actions.ask_agent(
				event({
					request: fakeRequest({ question: 'q', message_history: '["before"]' }),
					cookies: makeCookies({ access_token: 'tok' }),
					fetch: makeFetch()
						.mockResolvedValueOnce(jsonResponse([]))
						.mockResolvedValueOnce(jsonResponse(answer))
				})
			);
		const response = { score_ids: [], response: 'r' };
		expect(await ask({ response, message_history: ['before', 'after'] })).toMatchObject({
			agent_results: { message_history: ['before', 'after'] }
		});
		expect(await ask({ response, message_history: [] })).toMatchObject({
			agent_results: { message_history: ['before'] }
		});
	});

	it('fails 500 and logs when /scores fetch throws', async () => {
		const fetch = makeFetch().mockRejectedValueOnce(new Error('boom'));
		const result = await actions.ask_agent(
			event({
				request: fakeRequest({ question: 'q' }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		expect(result).toMatchObject({ status: 500 });
		expect(errSpy).toHaveBeenCalled();
	});
});

describe('add_imslp action', () => {
	it('fails 400 when imslp_id or file is missing', async () => {
		const result = await actions.add_imslp(
			event({
				request: fakeRequest({ imslp_id: '42' }), // no file
				cookies: makeCookies({ access_token: 'tok' }),
				fetch: vi.fn()
			})
		);
		expect(result).toMatchObject({ status: 400 });
	});

	it('uploads PDF + reads IMSLP metadata + saves on happy path', async () => {
		const fetch = makeFetch()
			.mockResolvedValueOnce(jsonResponse({ file_id: 'beethoven.pdf' })) // POST /pdf
			.mockResolvedValueOnce(jsonResponse([IMSLP_SCORE])) // GET /imslp/scores_by_ids
			.mockResolvedValueOnce(jsonResponse({ id: 1 })); // POST /scores
		const result = await actions.add_imslp(
			event({
				request: fakeRequest({ imslp_id: '42', file: pdfFile() }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		expect(result).toEqual({ success: true, scoreAdded: true, scoreId: 1, aiSkipped: false });
		const saved = JSON.parse(fetch.mock.calls[2][1]!.body as string);
		expect(saved).toMatchObject({ title: 'X', composer: 'Y', pdf_path: 'beethoven.pdf' });
	});

	it('fails 404 when IMSLP returns an empty array', async () => {
		const fetch = makeFetch()
			.mockResolvedValueOnce(jsonResponse({ file_id: 'x.pdf' }))
			.mockResolvedValueOnce(jsonResponse([]));
		const result = await actions.add_imslp(
			event({
				request: fakeRequest({ imslp_id: '42', file: pdfFile() }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		expect(result).toMatchObject({ status: 404 });
	});
});

describe('delete action', () => {
	it('fails 400 when id is missing', async () => {
		const result = await actions.delete(
			event({
				request: fakeRequest({}),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch: vi.fn()
			})
		);
		expect(result).toMatchObject({ status: 400 });
	});

	it('returns success on happy path', async () => {
		const fetch = makeFetch();
		const result = await actions.delete(
			event({
				request: fakeRequest({ id: '7' }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		expect(result).toEqual({ success: true });
		expect(fetch.mock.calls[0][1]!.method).toBe('DELETE');
	});

	it('fails with backend status when /scores DELETE returns non-OK', async () => {
		const fetch = vi.fn(async () => new Response(null, { status: 500 }));
		const result = await actions.delete(
			event({
				request: fakeRequest({ id: '7' }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		expect(result).toMatchObject({ status: 500 });
	});
});

describe('update_score action', () => {
	it('fails 401 when not authenticated', async () => {
		const result = await actions.update_score(
			event({
				request: fakeRequest({ id: '7', title: 't' }),
				cookies: makeCookies(),
				fetch: vi.fn()
			})
		);
		expect(result).toMatchObject({ status: 401 });
	});

	it('fails 400 when id is missing', async () => {
		const result = await actions.update_score(
			event({
				request: fakeRequest({ title: 't' }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch: vi.fn()
			})
		);
		expect(result).toMatchObject({ status: 400 });
	});

	it('PUTs only the submitted fields on happy path', async () => {
		const fetch = makeFetch().mockResolvedValueOnce(jsonResponse({ id: 7 }));
		const result = await actions.update_score(
			event({
				request: fakeRequest({
					id: '7',
					title: 'New Title',
					composer: 'New Composer',
					year: '1850',
					period: 'Romantic',
					difficulty: 'expert',
					short_description: 'short',
					long_description: 'long',
					youtube_url: 'https://example.com',
					genre: 'g',
					form: 'f',
					style: 's',
					key: 'C',
					instrumentation: 'piano',
					notable_interpreters: 'someone'
				}),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		expect(result).toEqual({ success: true, scoreUpdated: true });
		expect(fetch.mock.calls[0][1]!.method).toBe('PUT');
		expect(fetch.mock.calls[0][0]).toContain('/scores/7');
		const body = JSON.parse(fetch.mock.calls[0][1]!.body as string);
		expect(body).toMatchObject({
			title: 'New Title',
			composer: 'New Composer',
			year: 1850,
			period: 'Romantic',
			difficulty: 'expert',
			short_description: 'short',
			long_description: 'long',
			youtube_url: 'https://example.com',
			genre: 'g',
			form: 'f',
			style: 's',
			key: 'C',
			instrumentation: 'piano',
			notable_interpreters: 'someone'
		});
	});

	it('omits year when blank or non-numeric', async () => {
		const fetch = makeFetch().mockResolvedValueOnce(jsonResponse({ id: 7 }));
		await actions.update_score(
			event({
				request: fakeRequest({ id: '7', title: 't', year: '' }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		const body = JSON.parse(fetch.mock.calls[0][1]!.body as string);
		expect(body).not.toHaveProperty('year');
		expect(body).toMatchObject({ title: 't' });
	});

	it('forwards backend failure status', async () => {
		const fetch = vi.fn(async () => new Response(null, { status: 404 }));
		const result = await actions.update_score(
			event({
				request: fakeRequest({ id: '999', title: 't' }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		expect(result).toMatchObject({ status: 404, data: { error: 'Failed to update score' } });
	});
});

describe('recomplete action', () => {
	it('fails 400 when the score id is missing', async () => {
		const result = await actions.recomplete(
			event({
				request: fakeRequest({ title: 't' }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch: vi.fn()
			})
		);
		expect(result).toMatchObject({ status: 400 });
	});

	it('asks the backend to complete the stored score on happy path', async () => {
		const fetch = makeFetch().mockResolvedValueOnce(jsonResponse({ id: 7, year: 1850 })); // POST /complete_score
		const result = await actions.recomplete(
			event({
				request: fakeRequest({ id: '7', title: 't', composer: 'c', pdf_path: 'p.pdf' }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		expect(result).toEqual({ success: true });
		expect(fetch).toHaveBeenCalledTimes(1);
		expect(fetch.mock.calls[0][0]).toContain('/complete_score');
		expect(JSON.parse(fetch.mock.calls[0][1]!.body as string)).toEqual({ score_id: 7 });
	});

	it('passes the effort on, and ignores an unknown one', async () => {
		const fetch = makeFetch().mockResolvedValue(jsonResponse({ id: 7 }));
		await actions.recomplete(
			event({
				request: fakeRequest({ id: '7', effort: 'max' }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		expect(JSON.parse(fetch.mock.calls[0][1]!.body as string)).toEqual({ score_id: 7 });
		await actions.recomplete(
			event({
				request: fakeRequest({ id: '7', effort: 'detailed' }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		expect(JSON.parse(fetch.mock.calls[1][1]!.body as string)).toEqual({
			score_id: 7,
			effort: 'detailed'
		});
	});

	it("surfaces the backend's reason when /complete_score fails (e.g. out of credits)", async () => {
		const fetch = makeFetch(async () => jsonResponse({ detail: 'Not enough credits' }, 402));
		const result = await actions.recomplete(
			event({
				request: fakeRequest({ id: '7', title: 't', composer: 'c' }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		expect(result).toMatchObject({ status: 402, data: { error: 'Not enough credits' } });
	});

	it('says when the AI is already working on the score (409)', async () => {
		const fetch = makeFetch(async () => jsonResponse({ detail: 'already' }, 409));
		const result = await actions.recomplete(
			event({
				request: fakeRequest({ id: '7' }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		expect(result).toMatchObject({
			status: 409,
			data: { error: m.completion_already_running() }
		});
	});

	it('falls back to a generic message when /complete_score sends no detail', async () => {
		const fetch = makeFetch(async () => new Response('boom', { status: 500 }));
		const result = await actions.recomplete(
			event({
				request: fakeRequest({ id: '7', title: 't', composer: 'c' }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		expect(result).toMatchObject({
			status: 500,
			data: { error: 'Failed to complete score data with agent' }
		});
	});
});

describe('upload completion error', () => {
	it('passes the completion failure reason through with the saved score', async () => {
		const fetch = makeFetch()
			.mockResolvedValueOnce(jsonResponse({ file_id: 'f.pdf' })) // POST /pdf
			.mockResolvedValueOnce(jsonResponse({ id: 1 })) // POST /scores
			.mockResolvedValueOnce(jsonResponse({ detail: 'Not enough credits' }, 402)); // /complete_score
		const result = await actions.upload(
			event({
				request: fakeRequest({ title: 't', composer: 'c', file: pdfFile() }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		expect(result).toMatchObject({
			success: true,
			completionFailed: true,
			completionError: 'Not enough credits'
		});
	});
});

describe('ask_agent errors are tagged for the chat', () => {
	it('tags failures with formId "agent" so the page banner does not repeat them', async () => {
		const fetch = makeFetch(async () => jsonResponse({ detail: 'Not enough credits' }, 402));
		const result = await actions.ask_agent(
			event({
				request: fakeRequest({ question: 'q' }),
				cookies: makeCookies({ access_token: 'tok' }),
				fetch
			})
		);
		expect(result).toMatchObject({ data: { formId: 'agent' } });
	});
});
