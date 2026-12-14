import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Checkbox from '../Checkbox.svelte';

describe('Checkbox.svelte', () => {
  it('renders unchecked by default', async () => {
    render(Checkbox, { label: 'Task' });
    await expect.element(page.getByTestId('ui-checkbox')).toBeInTheDocument();
    const box = page.getByTestId('ui-checkbox').element().querySelector('.box');
    expect(box?.classList.contains('checked')).toBe(false);
  });

  it('renders checked state', async () => {
    render(Checkbox, { checked: true, label: 'Task' });
    const box = page.getByTestId('ui-checkbox').element().querySelector('.box');
    expect(box?.classList.contains('checked')).toBe(true);
  });

  it('shows label text', async () => {
    render(Checkbox, { label: 'My task' });
    await expect.element(page.getByText('My task')).toBeInTheDocument();
  });

  it('fires onchange on click', async () => {
    const fn = vi.fn();
    render(Checkbox, { onchange: fn });
    await page.getByTestId('ui-checkbox').click();
    expect(fn).toHaveBeenCalledOnce();
  });
});
