import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Modal from '../Modal.svelte';

describe('Modal.svelte', () => {
	it('renders panel when open=true', async () => {
		render(Modal, {
			open: true,
			title: 'Test modal',
			children: () => 'Body content'
		} as any);
		await expect.element(page.getByTestId('ui-modal')).toBeInTheDocument();
	});

	it('does not render panel when open=false', async () => {
		render(Modal, {
			open: false,
			title: 'Hidden modal',
			children: () => 'Body content'
		} as any);
		await expect.element(page.getByTestId('ui-modal')).not.toBeInTheDocument();
	});

	it('shows title when provided', async () => {
		render(Modal, {
			open: true,
			title: 'My Dialog',
			children: () => 'Content'
		} as any);
		await expect.element(page.getByText('My Dialog')).toBeInTheDocument();
	});

	it('shows subtitle when provided', async () => {
		render(Modal, {
			open: true,
			title: 'Title',
			subtitle: 'Extra info',
			children: () => 'Content'
		} as any);
		await expect.element(page.getByText('Extra info')).toBeInTheDocument();
	});

	it('has role=dialog and aria-modal on panel', async () => {
		render(Modal, {
			open: true,
			title: 'A11y check',
			children: () => 'Content'
		} as any);
		const panel = page.getByTestId('ui-modal');
		await expect.element(panel).toHaveAttribute('role', 'dialog');
		await expect.element(panel).toHaveAttribute('aria-modal', 'true');
	});

	it('calls onclose when close button is clicked', async () => {
		const fn = vi.fn();
		render(Modal, {
			open: true,
			title: 'Close me',
			onclose: fn,
			children: () => 'Content'
		} as any);
		await page.getByRole('button', { name: 'Close' }).click();
		expect(fn).toHaveBeenCalledOnce();
	});
});
