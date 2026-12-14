<script lang="ts">
  let { value, max = 100, size = 64, thickness = 6,
        color = 'var(--g400)', track = 'var(--bg2)', children }: {
    value: number; max?: number; size?: number; thickness?: number;
    color?: string; track?: string; children?: import('svelte').Snippet;
  } = $props();
  const r = $derived((size - thickness) / 2);
  const circ = $derived(2 * Math.PI * r);
  const pct = $derived(Math.min(1, Math.max(0, value / max)));
</script>

<div style="position: relative; width: {size}px; height: {size}px;">
  <svg width={size} height={size} style="transform: rotate(-90deg);">
    <circle cx={size/2} cy={size/2} r={r} stroke={track} stroke-width={thickness} fill="none" />
    <circle cx={size/2} cy={size/2} r={r} stroke={color} stroke-width={thickness} fill="none"
      stroke-dasharray="{circ * pct} {circ}" stroke-linecap="round" />
  </svg>
  <div class="donut-center" style="font-size: {size/4}px;" style:font-family="var(--sf)">
    {@render children?.()}
  </div>
</div>

<style>
.donut-center {
  position: absolute; inset: 0;
  display: flex; align-items: center; justify-content: center;
  font-weight: 500; color: var(--tx);
  letter-spacing: -0.02em;
}
</style>
