import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import PageTitle from '../PageTitle.svelte';

describe('PageTitle.svelte', () => {
  it('renders title', async () => {
    render(PageTitle, { title: 'Good morning.' });
    await expect.element(page.getByTestId('ui-page-title')).toBeInTheDocument();
    await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('Good morning.');
  });

  it('renders subtitle when provided', async () => {
    render(PageTitle, { title: 'Hello', subtitle: '3 of 5 habits kept.' });
    await expect.element(page.getByText('3 of 5 habits kept.')).toBeInTheDocument();
  });

  it('does not render subtitle element when omitted', async () => {
    render(PageTitle, { title: 'Hello' });
    const el = page.getByTestId('ui-page-title').element().querySelector('.subtitle');
    expect(el).toBeNull();
  });
});
