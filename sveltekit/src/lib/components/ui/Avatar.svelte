<script lang="ts">
  let { name, color = 'var(--g400)', size = 32, extraClass = '' }: {
    name: string; color?: string; size?: number; extraClass?: string;
  } = $props();
  const initials = $derived(name.split(' ').map(p => p[0]).slice(0, 2).join('').toUpperCase());
</script>

<span
  class="avatar {extraClass}"
  style="
    width: {size}px; height: {size}px; border-radius: {size}px;
    background: color-mix(in srgb, {color} 18%, var(--bg3));
    color: {color};
    font-size: {size * 0.4}px;
    font-family: var(--sf);
  "
>{initials}</span>

<style>
.avatar {
  display: inline-flex; align-items: center; justify-content: center;
  font-weight: 600; letter-spacing: 0.02em;
  flex-shrink: 0; user-select: none;
}
</style>
