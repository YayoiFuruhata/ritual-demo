import { describe, expect, it } from 'vitest';
import { renderMarkdown } from './markdown';

describe('renderMarkdown', () => {
	it('renders common markdown elements', () => {
		const html = renderMarkdown('**Bold**\n\n- item\n\n[Source](https://example.com)');
		expect(html).toContain('<strong>Bold</strong>');
		expect(html).toContain('<li>item</li>');
		expect(html).toContain('href="https://example.com"');
	});

	it('sanitizes unsafe html', () => {
		const html = renderMarkdown('Hello <script>alert(1)</script> world');
		expect(html).not.toContain('<script>');
		expect(html).toContain('<p>Hello  world</p>');
	});
});
