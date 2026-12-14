import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import PersonChip from '../PersonChip.svelte';

describe('PersonChip.svelte', () => {
  it('renders name', async () => {
    render(PersonChip, { name: 'Demo Person', color: '#4f7f1c' });
    await expect.element(page.getByTestId('ui-person-chip')).toBeInTheDocument();
    await expect.element(page.getByText('Demo Person')).toBeInTheDocument();
  });

  it('shows two-letter initials', async () => {
    render(PersonChip, { name: 'Alpha Beta', color: '#e2eed0' });
    await expect.element(page.getByText('AB')).toBeInTheDocument();
  });

  it('applies sm class by default', async () => {
    render(PersonChip, { name: 'Alpha Beta' });
    await expect.element(page.getByTestId('ui-person-chip')).toHaveClass('person-chip-sm');
  });

  it('applies md class when size=md', async () => {
    render(PersonChip, { name: 'Alpha Beta', size: 'md' });
    await expect.element(page.getByTestId('ui-person-chip')).toHaveClass('person-chip-md');
  });
});
