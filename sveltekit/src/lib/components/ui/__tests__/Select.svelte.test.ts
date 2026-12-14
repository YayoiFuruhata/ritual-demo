import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Select from '../Select.svelte';

describe('Select.svelte', () => {
  it('renders with options', async () => {
    render(Select, {
      value: 'a',
      children: () => '<option value="a">A</option><option value="b">B</option>',
    } as any);
    await expect.element(page.getByTestId('ui-select')).toBeInTheDocument();
  });
});
