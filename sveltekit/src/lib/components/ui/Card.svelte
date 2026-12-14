<script lang="ts">
  import type { Snippet } from 'svelte';
  let {
    padding = 16,
    hover = false,
    class: extraClass = '',
    onclick,
    children,
  }: {
    padding?: number;
    hover?: boolean;
    class?: string;
    onclick?: (e: MouseEvent) => void;
    children: Snippet;
  } = $props();

  let hovered = $state(false);
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
  data-testid="ui-card"
  class="card {extraClass}"
  class:lifted={hover && hovered}
  style:padding="{padding}px"
  onmouseenter={() => (hovered = true)}
  onmouseleave={() => (hovered = false)}
  {onclick}
  role={onclick ? 'button' : undefined}
  tabindex={onclick ? 0 : undefined}
>
  {@render children()}
</div>

<style>
  .card {
    background: color-mix(in srgb, var(--bg3) 96%, transparent);
    border: 0.5px solid var(--bd);
    border-radius: var(--surface-radius);
    box-shadow: var(--shadow-sm);
    transition: all 0.18s ease;
    cursor: default;
  }
  .card[role='button'] { cursor: pointer; }
  .card.lifted {
    border-color: var(--bd2);
    box-shadow: var(--shadow-md);
    transform: translateY(-1px);
  }
  @media (prefers-reduced-motion: reduce) {
    .card { transition: none; }
    .card.lifted { transform: none; }
  }
</style>
