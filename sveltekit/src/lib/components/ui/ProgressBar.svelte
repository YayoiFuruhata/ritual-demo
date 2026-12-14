<script lang="ts">
  let {
    value,
    max = 100,
    color = 'var(--g400)',
  }: {
    value: number;
    max?: number;
    color?: string;
  } = $props();

  let pct = $derived(Math.min(100, Math.max(0, (value / max) * 100)));
</script>

<div data-testid="ui-progress-bar" class="track" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}>
  <div class="fill" style:width="{pct}%" style:background={color}></div>
</div>

<style>
  .track {
    height: 6px;
    background: var(--bg2);
    border-radius: 3px;
    overflow: hidden;
  }
  .fill {
    height: 100%;
    border-radius: 3px;
    transition: width 0.18s ease;
  }
  @media (prefers-reduced-motion: reduce) {
    .fill { transition: none; }
  }
</style>
