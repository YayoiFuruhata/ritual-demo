<script lang="ts">
  import type { Snippet } from 'svelte';
  let {
    title,
    subtitle,
    action,
  }: {
    title: string;
    subtitle?: string;
    action?: Snippet;
  } = $props();
</script>

<div data-testid="ui-page-title" class="page-title">
  <div class="text">
    <h1 class="title">{title}</h1>
    {#if subtitle}
      <div class="subtitle">{subtitle}</div>
    {/if}
  </div>
  {#if action}
    <div class="action">{@render action()}</div>
  {/if}
</div>

<style>
  .page-title {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    margin: var(--space-5) 0 var(--space-4);
    gap: var(--space-4);
  }
  .text { min-width: 0; flex: 1; }
  .title {
    margin: 0;
    font-family: var(--sf);
    font-size: var(--text-4xl);
    font-weight: 500;
    letter-spacing: -0.03em;
    line-height: 1.05;
    color: var(--tx);
  }
  .subtitle {
    font-size: var(--text-sm-md);
    color: var(--tx2);
    margin-top: 6px;
  }
  .action { flex-shrink: 0; }
</style>
