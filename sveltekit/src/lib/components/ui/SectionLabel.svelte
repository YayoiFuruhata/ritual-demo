<script lang="ts">
  import type { Snippet } from 'svelte';
  let { children }: { children: Snippet } = $props();
</script>

<div data-testid="ui-section-label" class="section-label">
  {@render children()}
</div>

<style>
  .section-label {
    font-size: var(--text-xs);
    letter-spacing: 0.14em;
    text-transform: uppercase;
    font-weight: 700;
    color: var(--tx3);
    margin-bottom: 8px;
  }
</style>
