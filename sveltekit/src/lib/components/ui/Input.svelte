<script lang="ts">
  let {
    value = $bindable(''),
    ...rest
  }: {
    value?: string;
    [key: string]: unknown;
  } = $props();

  let focused = $state(false);
</script>

<input
  data-testid="ui-input"
  class="input"
  class:focused
  bind:value
  onfocus={() => (focused = true)}
  onblur={() => (focused = false)}
  {...rest}
/>

<style>
  .input {
    width: 100%;
    box-sizing: border-box;
    font-family: var(--ss);
    font-size: var(--text-sm-md);
    color: var(--tx);
    background: var(--bg3);
    border: 0.5px solid var(--bd);
    border-radius: var(--radius-md);
    padding: 9px var(--space-3);
    outline: none;
    transition: all 0.12s ease;
  }
  .input.focused,
  .input:focus {
    border-color: var(--g500, #4f7f1c);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--g500, #4f7f1c) 22%, transparent);
  }
  @media (prefers-reduced-motion: reduce) {
    .input { transition: none; }
  }
</style>
