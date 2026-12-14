import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Button from '../Button.svelte';

describe('Button.svelte', () => {
  it('renders with default props', async () => {
    render(Button, { children: () => 'Click' } as any);
    await expect.element(page.getByTestId('ui-button')).toBeInTheDocument();
  });

  it('applies secondary class by default', async () => {
    render(Button, { children: () => 'Click' } as any);
    await expect.element(page.getByTestId('ui-button')).toHaveClass('btn-secondary');
  });

  it('applies primary class when kind=primary', async () => {
    render(Button, { kind: 'primary', children: () => 'Click' } as any);
    await expect.element(page.getByTestId('ui-button')).toHaveClass('btn-primary');
  });

  it('applies sm size class', async () => {
    render(Button, { size: 'sm', children: () => 'Click' } as any);
    await expect.element(page.getByTestId('ui-button')).toHaveClass('btn-sm');
  });

  it('is disabled when disabled=true', async () => {
    render(Button, { disabled: true, children: () => 'Click' } as any);
    await expect.element(page.getByTestId('ui-button')).toBeDisabled();
  });

  it('fires onclick', async () => {
    const fn = vi.fn();
    render(Button, { onclick: fn, children: () => 'Click' } as any);
    await page.getByTestId('ui-button').click();
    expect(fn).toHaveBeenCalledOnce();
  });
});
