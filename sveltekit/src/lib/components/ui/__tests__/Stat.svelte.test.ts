import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Stat from '../Stat.svelte';

describe('Stat.svelte', () => {
  it('renders value and label', async () => {
    render(Stat, { value: 42, label: 'Days kept' });
    await expect.element(page.getByTestId('ui-stat')).toBeInTheDocument();
    await expect.element(page.getByText('42')).toBeInTheDocument();
    await expect.element(page.getByText('DAYS KEPT')).toBeInTheDocument();
  });

  it('applies custom color', async () => {
    render(Stat, { value: 7, label: 'Goals', color: '#4f7f1c' });
    const value = page.getByTestId('ui-stat').element().querySelector('.value') as HTMLElement;
    expect(value?.style.color).toBe('rgb(79, 127, 28)');
  });
});
