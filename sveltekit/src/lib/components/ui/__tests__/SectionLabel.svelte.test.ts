import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import SectionLabel from '../SectionLabel.svelte';

describe('SectionLabel.svelte', () => {
  it('renders children', async () => {
    render(SectionLabel, { children: () => 'Browse' } as any);
    await expect.element(page.getByTestId('ui-section-label')).toBeInTheDocument();
    await expect.element(page.getByText('Browse')).toBeInTheDocument();
  });
});
