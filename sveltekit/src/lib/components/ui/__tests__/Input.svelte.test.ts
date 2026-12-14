import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Input from '../Input.svelte';

describe('Input.svelte', () => {
  it('renders with default props', async () => {
    render(Input, {});
    await expect.element(page.getByTestId('ui-input')).toBeInTheDocument();
  });

  it('accepts a placeholder', async () => {
    render(Input, { placeholder: 'Enter text' });
    await expect.element(page.getByTestId('ui-input')).toHaveAttribute('placeholder', 'Enter text');
  });

  it('reflects value prop', async () => {
    render(Input, { value: 'hello' });
    await expect.element(page.getByTestId('ui-input')).toHaveValue('hello');
  });
});
