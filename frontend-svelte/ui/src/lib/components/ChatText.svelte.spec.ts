import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import ChatText from './ChatText.svelte';

describe('ChatText.svelte', () => {
	it('shows **bold** and *italic* without the asterisks', async () => {
		const { container } = await render(ChatText, {
			text: 'Try the **Sonata facile**, *K. 545*.\nEnjoy'
		});
		await expect.element(page.getByText('Sonata facile')).toBeInTheDocument();
		expect(container.querySelector('strong')?.textContent).toBe('Sonata facile');
		expect(container.querySelector('em')?.textContent).toBe('K. 545');
		expect(container.textContent).not.toContain('*');
	});

	it('never renders HTML from the answer', async () => {
		const { container } = await render(ChatText, { text: '<b>hi</b>' });
		expect(container.querySelector('b')).toBeNull();
		expect(container.textContent).toContain('<b>hi</b>');
	});
});
