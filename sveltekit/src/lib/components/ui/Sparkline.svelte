<script lang="ts">
  let { values, width = 120, height = 28,
        color = 'var(--g400)', fill = true, extraClass = '' }: {
    values: number[]; width?: number; height?: number;
    color?: string; fill?: boolean; extraClass?: string;
  } = $props();

  const pts = $derived.by(() => {
    const hi = Math.max(...values, 1);
    const lo = Math.min(...values, 0);
    const range = hi - lo || 1;
    return values.map((v, i) => ({
      x: (i / Math.max(values.length - 1, 1)) * width,
      y: height - 2 - ((v - lo) / range) * (height - 4)
    }));
  });
  const linePath = $derived(pts.map(({x, y}, i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' '));
  const areaPath = $derived(`${linePath} L${width} ${height} L0 ${height} Z`);
  const last = $derived(pts[pts.length - 1]);
</script>

<svg {width} {height} class="sparkline {extraClass}" style="display: block;">
  {#if fill}
    <path d={areaPath} fill={color} opacity="0.14" />
  {/if}
  <path d={linePath} fill="none" stroke={color} stroke-width="1.5"
    stroke-linecap="round" stroke-linejoin="round" />
  {#if last}
    <circle cx={last.x} cy={last.y} r="2.5" fill={color} />
  {/if}
</svg>
