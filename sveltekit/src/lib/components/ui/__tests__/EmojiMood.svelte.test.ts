import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import EmojiMood from '../EmojiMood.svelte';

describe('EmojiMood.svelte', () => {
  it('renders 5 mood buttons', async () => {
    render(EmojiMood, {});
    const grid = page.getByTestId('ui-emoji-mood');
    await expect.element(grid).toBeInTheDocument();
    const btns = grid.element().querySelectorAll('button');
    expect(btns.length).toBe(5);
  });

  it('marks the active mood with active class', async () => {
    render(EmojiMood, { value: 4 });
    const btns = page.getByTestId('ui-emoji-mood').element().querySelectorAll('button');
    const activeBtns = Array.from(btns).filter((b) => b.classList.contains('active'));
    expect(activeBtns.length).toBe(1);
  });

  it('fires onchange when a mood is clicked', async () => {
    const fn = vi.fn();
    render(EmojiMood, { onchange: fn });
    const btns = page.getByTestId('ui-emoji-mood').element().querySelectorAll('button');
    await (btns[0] as HTMLElement).click();
    expect(fn).toHaveBeenCalledWith(5);
  });
});
