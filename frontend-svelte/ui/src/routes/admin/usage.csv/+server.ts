import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { apiFetch } from '#lib/server/fetchApi.js';
import type { UsageRow } from '#lib/types.js';
import { csvCell } from '#lib/csv.js';

const COLUMNS: (keyof UsageRow)[] = [
	'user_id',
	'username',
	'email',
	'plan',
	'requests',
	'input_tokens',
	'output_tokens',
	'cost',
	'granted',
	'ai_used',
	'ai_allowance',
	'storage_used',
	'storage_limit'
];

// Money columns are µCHF in the API; the CSV gives francs.
const MONEY = new Set<keyof UsageRow>(['cost', 'granted', 'ai_used', 'ai_allowance']);
const header = (c: keyof UsageRow) => (MONEY.has(c) ? `${c}_chf` : c);
const value = (r: UsageRow, c: keyof UsageRow) =>
	MONEY.has(c) ? (Number(r[c]) / 1_000_000).toFixed(6) : r[c];

/** The admin usage table for a month (`?month=YYYY-MM`, default this one) as CSV. */
export const GET: RequestHandler = async ({ url, cookies, fetch }) => {
	const token = cookies.get('access_token');
	if (!token) error(401, 'Unauthorized');
	const month = url.searchParams.get('month') ?? '';
	const valid = /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
	const res = await apiFetch(fetch, token)(`/admin/usage${valid ? `?month=${month}` : ''}`);
	if (!res.ok) error(res.status, 'Usage unavailable');
	const rows: UsageRow[] = await res.json();
	const lines = [
		COLUMNS.map(header).join(','),
		...rows.map((r) => COLUMNS.map((c) => csvCell(value(r, c))).join(','))
	];
	const name = `scoreguide-usage-${valid ? month : 'current'}.csv`;
	return new Response(lines.join('\n') + '\n', {
		headers: {
			'Content-Type': 'text/csv; charset=utf-8',
			'Content-Disposition': `attachment; filename="${name}"`
		}
	});
};
