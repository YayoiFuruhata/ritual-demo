import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Card from '../Card.svelte';

describe('Card.svelte', () => {
  it('renders with default props', async () => {
    render(Card, { children: () => 'hello' } as any);
    await expect.element(page.getByTestId('ui-card')).toBeInTheDocument();
  });

  it('applies custom padding via style', async () => {
    render(Card, { padding: 24, children: () => '' } as any);
    const el = page.getByTestId('ui-card');
    await expect.element(el).toHaveStyle({ padding: '24px' });
  });

  it('adds role=button and tabindex when onclick provided', async () => {
    render(Card, { onclick: () => {}, children: () => '' } as any);
    const el = page.getByTestId('ui-card');
    await expect.element(el).toHaveAttribute('role', 'button');
    await expect.element(el).toHaveAttribute('tabindex', '0');
  });
});
