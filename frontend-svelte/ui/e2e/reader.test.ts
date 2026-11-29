import { expect, test } from '@playwright/test';

async function login(page: import('@playwright/test').Page) {
	await page.goto('/login');
	await page.locator('input[name="username"]').fill('test');
	await page.locator('input[name="password"]').fill('hunter2');
	await page.getByRole('button', { name: /^login$/i }).click();
	await expect(page).toHaveURL('/home');
}

test.describe('reader page', () => {
	test('shows the "not found" message for an unknown score id', async ({ page }) => {
		await login(page);
		await page.goto('/reader/999');
		await expect(
			page.getByRole('heading', { name: /not in your library any more/i })
		).toBeVisible();
		await expect(page.getByRole('link', { name: 'Go to my scores' })).toBeVisible();
	});

	test('closing the last tab leaves the reader empty, also on the next visit', async ({ page }) => {
		await login(page);
		await page.goto('/reader/1');
		await expect(page.getByRole('heading', { name: 'Moonlight Sonata' })).toBeVisible();
		const close = page.getByRole('button', { name: /close moonlight sonata/i });
		// Before hydration the click is lost: retry.
		await expect(async () => {
			await close.click();
			await expect(page).toHaveURL('/reader', { timeout: 1000 });
		}).toPass();
		await expect(page.getByRole('heading', { name: 'No score open' })).toBeVisible();
		await page.goto('/reader');
		await expect(page).toHaveURL('/reader');
		await expect(page.getByRole('heading', { name: 'No score open' })).toBeVisible();
	});

	test('wires the score viewer to the PDF proxy', async ({ page }) => {
		await login(page);
		const pdfRequest = page.waitForRequest((r) => r.url().includes('/api/pdf/moonlight.pdf'));
		await page.goto('/reader/1');
		await expect(page.getByRole('heading', { name: 'Moonlight Sonata' })).toBeVisible();
		await expect(page.getByRole('region', { name: 'Moonlight Sonata' })).toBeVisible();
		// Smoke check only — the stub backend doesn't serve real PDF bytes, so
		// the viewer requests the PDF through the proxy and reports the failure.
		await pdfRequest;
		await expect(
			page.getByRole('alert').filter({ hasText: 'Could not load this PDF.' })
		).toBeVisible();
		await expect(page.getByRole('button', { name: 'Full screen' }).first()).toBeVisible();
	});

	test('a long contents list scrolls in its panel and keeps the score on screen', async ({
		page
	}) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await login(page);
		await page.goto('/reader/2');
		const viewer = page.getByRole('region', { name: 'Long Suite' });
		await expect(viewer).toBeVisible();

		const box = await viewer.boundingBox();
		expect(box!.y + box!.height).toBeLessThanOrEqual(800);

		const panel = page.getByRole('complementary', { name: 'Contents' }).first();
		await expect(panel.getByRole('button', { name: /Movement 40/ })).toBeAttached();
		const scrollable = await panel.evaluate((el) => el.scrollHeight > el.clientHeight);
		expect(scrollable).toBe(true);
	});
});
