import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Tabs from '../Tabs.svelte';

const TABS = [
	{ id: 'a', label: 'Alpha' },
	{ id: 'b', label: 'Beta', count: 3 },
	{ id: 'c', label: 'Gamma' }
];

describe('Tabs.svelte', () => {
	it('renders the tab rail', async () => {
		render(Tabs, { tabs: TABS, value: 'a' });
		await expect.element(page.getByTestId('ui-tabs')).toBeInTheDocument();
	});

	it('renders all tab labels', async () => {
		render(Tabs, { tabs: TABS, value: 'a' });
		await expect.element(page.getByText('Alpha')).toBeInTheDocument();
		await expect.element(page.getByText('Beta')).toBeInTheDocument();
		await expect.element(page.getByText('Gamma')).toBeInTheDocument();
	});

	it('marks active tab with aria-selected', async () => {
		render(Tabs, { tabs: TABS, value: 'b' });
		const buttons = page.getByRole('tab');
		await expect.element(buttons.nth(1)).toHaveAttribute('aria-selected', 'true');
		await expect.element(buttons.nth(0)).toHaveAttribute('aria-selected', 'false');
	});

	it('shows count badge when provided', async () => {
		render(Tabs, { tabs: TABS, value: 'a' });
		await expect.element(page.getByText('3')).toBeInTheDocument();
	});

	it('calls onchange when a tab is clicked', async () => {
		const fn = vi.fn();
		render(Tabs, { tabs: TABS, value: 'a', onchange: fn });
		await page.getByText('Beta').click();
		expect(fn).toHaveBeenCalledWith('b');
	});
});
