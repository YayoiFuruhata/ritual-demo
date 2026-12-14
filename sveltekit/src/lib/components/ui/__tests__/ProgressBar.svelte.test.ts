import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import ProgressBar from '../ProgressBar.svelte';

describe('ProgressBar.svelte', () => {
  it('renders with value', async () => {
    render(ProgressBar, { value: 50 });
    await expect.element(page.getByTestId('ui-progress-bar')).toBeInTheDocument();
  });

  it('sets aria attributes', async () => {
    render(ProgressBar, { value: 30, max: 60 });
    const el = page.getByTestId('ui-progress-bar');
    await expect.element(el).toHaveAttribute('aria-valuenow', '30');
    await expect.element(el).toHaveAttribute('aria-valuemax', '60');
  });

  it('fills 50% width at value=50 max=100', async () => {
    render(ProgressBar, { value: 50 });
    const fill = page.getByTestId('ui-progress-bar').element().querySelector('.fill') as HTMLElement;
    expect(fill?.style.width).toBe('50%');
  });

  it('clamps to 100% when value exceeds max', async () => {
    render(ProgressBar, { value: 200 });
    const fill = page.getByTestId('ui-progress-bar').element().querySelector('.fill') as HTMLElement;
    expect(fill?.style.width).toBe('100%');
  });
});
