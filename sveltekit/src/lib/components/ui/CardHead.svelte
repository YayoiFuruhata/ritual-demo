<script lang="ts">
  import SectionLabel from './SectionLabel.svelte';
  let { eyebrow, title, hint, action }: {
    eyebrow?: string; title?: string;
    hint?: import('svelte').Snippet; action?: import('svelte').Snippet;
  } = $props();
</script>

<div class="card-head">
  <div class="card-head__left">
    {#if eyebrow}<SectionLabel>{eyebrow}</SectionLabel>{/if}
    {#if title}<h3 class="card-head__title" style:font-family="var(--sf)">{title}</h3>{/if}
    {#if hint}<div class="card-head__hint">{@render hint()}</div>{/if}
  </div>
  {#if action}{@render action()}{/if}
</div>

<style>
.card-head {
  display: flex; align-items: flex-end; justify-content: space-between;
  gap: var(--space-3); margin-bottom: var(--space-3-5);
}
.card-head__left { min-width: 0; }
/* SectionLabel is a child component — must use :global() to override its margin */
.card-head :global(.section-label) { margin-bottom: var(--space-1-5); }
.card-head__title {
  margin: 0; font-size: var(--text-2xl); font-weight: 500;
  letter-spacing: -0.02em; line-height: 1.1; color: inherit;
}
.card-head__hint { margin-top: var(--space-1); font-size: var(--text-xs); color: var(--tx3); }
</style>
