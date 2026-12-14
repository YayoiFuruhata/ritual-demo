import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Switch from '../Switch.svelte';

const STRING_OPTS = ['log', 'calendar'];
const OBJ_OPTS = [
	{ id: 'month', label: 'Month' },
	{ id: 'year', label: 'Year' }
];

describe('Switch.svelte', () => {
	it('renders the switch track', async () => {
		render(Switch, { options: STRING_OPTS, value: 'log' });
		await expect.element(page.getByTestId('ui-switch')).toBeInTheDocument();
	});

	it('renders string options', async () => {
		render(Switch, { options: STRING_OPTS, value: 'log' });
		await expect.element(page.getByText('log')).toBeInTheDocument();
		await expect.element(page.getByText('calendar')).toBeInTheDocument();
	});

	it('renders object options', async () => {
		render(Switch, { options: OBJ_OPTS, value: 'month' });
		await expect.element(page.getByText('Month')).toBeInTheDocument();
		await expect.element(page.getByText('Year')).toBeInTheDocument();
	});

	it('marks active option with aria-pressed', async () => {
		render(Switch, { options: OBJ_OPTS, value: 'year' });
		const buttons = page.getByRole('button');
		await expect.element(buttons.nth(0)).toHaveAttribute('aria-pressed', 'false');
		await expect.element(buttons.nth(1)).toHaveAttribute('aria-pressed', 'true');
	});

	it('calls onchange when option is clicked', async () => {
		const fn = vi.fn();
		render(Switch, { options: STRING_OPTS, value: 'log', onchange: fn });
		await page.getByText('calendar').click();
		expect(fn).toHaveBeenCalledWith('calendar');
	});
});
