import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Chip from '../Chip.svelte';

describe('Chip.svelte', () => {
  it('renders with default neutral tone', async () => {
    render(Chip, { children: () => 'Tag' } as any);
    await expect.element(page.getByTestId('ui-chip')).toBeInTheDocument();
  });

  it('renders green tone with correct background', async () => {
    render(Chip, { tone: 'green', children: () => 'Tag' } as any);
    const el = page.getByTestId('ui-chip');
    await expect.element(el).toHaveStyle({ background: '#e2eed0' });
  });

  it('renders red tone', async () => {
    render(Chip, { tone: 'red', children: () => 'Alert' } as any);
    await expect.element(page.getByTestId('ui-chip')).toHaveStyle({ background: '#fce8e8' });
  });
});
