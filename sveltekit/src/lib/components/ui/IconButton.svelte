<script lang="ts">
  import type { Snippet } from 'svelte';
  let {
    title,
    onclick,
    children,
  }: {
    title: string;
    onclick?: (e: MouseEvent) => void;
    children: Snippet;
  } = $props();
</script>

<button
  data-testid="ui-icon-button"
  type="button"
  {title}
  aria-label={title}
  class="icon-btn"
  {onclick}
>
  {@render children()}
</button>

<style>
  .icon-btn {
    width: 32px;
    height: 32px;
    border-radius: var(--radius-sm);
    border: 0.5px solid transparent;
    background: transparent;
    color: var(--tx3);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: all 0.12s ease;
    font-size: 16px;
    padding: 0;
  }
  .icon-btn:hover { background: var(--bg2); color: var(--tx2); }
  @media (prefers-reduced-motion: reduce) {
    .icon-btn { transition: none; }
  }
</style>
