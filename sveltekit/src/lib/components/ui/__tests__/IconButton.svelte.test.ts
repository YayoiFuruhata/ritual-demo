import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import IconButton from '../IconButton.svelte';

describe('IconButton.svelte', () => {
  it('renders with title and aria-label', async () => {
    render(IconButton, { title: 'Settings', children: () => '⚙' } as any);
    const el = page.getByTestId('ui-icon-button');
    await expect.element(el).toBeInTheDocument();
    await expect.element(el).toHaveAttribute('aria-label', 'Settings');
    await expect.element(el).toHaveAttribute('title', 'Settings');
  });

  it('fires onclick', async () => {
    const fn = vi.fn();
    render(IconButton, { title: 'x', onclick: fn, children: () => '×' } as any);
    await page.getByTestId('ui-icon-button').click();
    expect(fn).toHaveBeenCalledOnce();
  });
});
