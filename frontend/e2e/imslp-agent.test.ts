import { expect, test } from '@playwright/test';

for (const width of [375, 1280]) {
	test(`the assistant's table shows whole titles at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 800 });
		await page.goto('/login');
		await page.locator('input[name="username"]').fill('test');
		await page.locator('input[name="password"]').fill('hunter2');
		await page.getByRole('button', { name: /^login$/i }).click();
		await expect(page).toHaveURL('/home');

		await page.goto('/db-viewer');
		const imslp = page.getByRole('tab', { name: /imslp/i });
		// Retried: a click made before hydration is lost.
		await expect(async () => {
			await page.getByRole('tab', { name: /add new score/i }).click();
			await expect(imslp).toBeVisible({ timeout: 1000 });
		}).toPass();
		await imslp.click();
		await page.getByText('Ask the assistant').click();
		const question = page.locator('details input[name="question"]');
		await question.fill('Schubert sonatas');
		await question.press('Enter');

		for (const title of [
			'Piano Sonata in F-sharp minor, D.571',
			'Piano Sonata in B-flat major, D.960'
		]) {
			const cell = page.getByRole('cell', { name: title });
			await expect(cell).toBeVisible();
			// Nothing of the title is cut off, and it fits without scrolling sideways.
			expect(await cell.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
			const box = (await cell.boundingBox())!;
			expect(box.x + box.width).toBeLessThanOrEqual(width);
		}
	});
}
