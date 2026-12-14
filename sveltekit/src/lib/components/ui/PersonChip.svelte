<script lang="ts">
  let {
    name,
    color,
    size = 'sm',
  }: {
    name: string;
    color?: string;
    size?: 'sm' | 'md';
  } = $props();

  let initials = $derived(
    name
      .split(' ')
      .map((p) => p[0])
      .slice(0, 2)
      .join('')
      .toUpperCase()
  );
  let avatarSize = $derived(size === 'md' ? 22 : 18);
</script>

<span data-testid="ui-person-chip" class="person-chip person-chip-{size}">
  <span
    class="avatar"
    style:width="{avatarSize}px"
    style:height="{avatarSize}px"
    style:background={color ?? 'var(--bg2)'}
    style:font-size="{avatarSize * 0.45}px"
  >{initials}</span>
  <span class="name">{name}</span>
</span>

<style>
  .person-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background: var(--bg2);
    border-radius: var(--radius-pill);
    padding: 2px var(--space-2) 2px 3px;
    font-size: var(--text-sm);
    font-weight: 500;
    color: var(--tx);
    white-space: nowrap;
  }
  .avatar {
    border-radius: 50%;
    color: #fff;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-family: var(--sf);
    font-weight: 600;
    flex-shrink: 0;
  }
  .person-chip-md { font-size: var(--text-sm-md); padding: 3px var(--space-2-5) 3px var(--space-1); }
  .name { line-height: 1; }
</style>
