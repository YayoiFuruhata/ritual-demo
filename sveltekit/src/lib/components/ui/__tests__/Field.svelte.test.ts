import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Field from '../Field.svelte';

describe('Field.svelte', () => {
  it('renders label and children', async () => {
    render(Field, { label: 'Name', children: () => '<input />' } as any);
    await expect.element(page.getByTestId('ui-field')).toBeInTheDocument();
    await expect.element(page.getByText('NAME')).toBeInTheDocument();
  });
});
