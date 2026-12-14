<script lang="ts">
  import type { Snippet } from 'svelte';
  let {
    label,
    children,
  }: {
    label: string;
    children: Snippet;
  } = $props();
</script>

<div data-testid="ui-field" class="field">
  <span class="field-label">{label}</span>
  {@render children()}
</div>

<style>
  .field {
    display: flex;
    flex-direction: column;
  }
  .field-label {
    font-size: var(--text-xs);
    letter-spacing: 0.12em;
    text-transform: uppercase;
    font-weight: 700;
    color: var(--tx3);
    margin-bottom: 6px;
  }
</style>
