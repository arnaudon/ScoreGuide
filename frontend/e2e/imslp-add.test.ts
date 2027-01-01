import { expect, test, type Page } from '@playwright/test';

async function login(page: Page) {
	await page.goto('/login');
	await page.locator('input[name="username"]').fill('test');
	await page.locator('input[name="password"]').fill('hunter2');
	await page.getByRole('button', { name: /^login$/i }).click();
	await expect(page).toHaveURL('/home');
}

/** Picks an IMSLP work on the page and adds it with a PDF. */
async function add(page: Page, title: string, effort?: string) {
	const work = page.getByText(title).first();
	// Retried: text typed before hydration does not search.
	await expect(async () => {
		await page.getByRole('searchbox', { name: /imslp/i }).fill('');
		await page.getByRole('searchbox', { name: /imslp/i }).fill('satie');
		await expect(work).toBeVisible({ timeout: 2000 });
	}).toPass();
	await work.click();
	const dialog = page.getByRole('dialog');
	await expect(dialog.getByLabel(/AI fill-in/)).toHaveValue('quick');
	if (effort) await dialog.getByLabel(/AI fill-in/).selectOption(effort);
	await dialog.locator('input[type="file"]').setInputFiles({
		name: 'satie.pdf',
		mimeType: 'application/pdf',
		buffer: Buffer.from('%PDF-')
	});
	await dialog.getByRole('button', { name: 'Add Score' }).click();
	await expect(dialog).toHaveCount(0);
}

test('a score added from IMSLP on the home page is filled in by the AI', async ({ page }) => {
	await login(page);
	await add(page, 'Gymnopédies');
	await expect(page.getByText('Added to your library.')).toBeVisible();
	await expect(page.getByText(/The AI is filling in its details/)).toBeVisible();
	await expect(page.getByText('The AI has filled in its details.')).toBeVisible();
});

test.describe('on the library page', () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
		await page.goto('/db-viewer');
		const imslp = page.getByRole('tab', { name: /imslp/i });
		await expect(async () => {
			await page.getByRole('tab', { name: /add new score/i }).click();
			await expect(imslp).toBeVisible({ timeout: 1000 });
		}).toPass();
		await imslp.click();
	});

	test('a score added from IMSLP is filled in by the AI', async ({ page }) => {
		await add(page, 'Gymnopédies');
		await expect(page.getByText('Score added successfully!')).toBeVisible();
		await expect(page.getByText('The AI has filled in its details.')).toBeVisible();
	});

	test('says why the AI could not fill it in', async ({ page }) => {
		await add(page, 'Gnossiennes');
		await expect(page.getByText('Score added successfully!')).toBeVisible();
		await expect(page.getByText(/couldn't enrich the metadata.*\(No credit\)/)).toBeVisible();
	});

	test('"No AI" adds the score as it is', async ({ page }) => {
		const runs: string[] = [];
		page.on('request', (r) => {
			if (r.url().includes('recomplete')) runs.push(r.url());
		});
		await add(page, 'Gymnopédies', 'none');
		await expect(page.getByText(/You can fill in its details from its card/)).toBeVisible();
		expect(runs).toEqual([]);
	});
});
