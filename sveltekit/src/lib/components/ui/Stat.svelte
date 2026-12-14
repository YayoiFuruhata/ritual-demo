<script lang="ts">
  let {
    value,
    label,
    color = 'var(--tx)',
  }: {
    value: string | number;
    label: string;
    color?: string;
  } = $props();
</script>

<div data-testid="ui-stat" class="stat">
  <div class="value" style:color>{value}</div>
  <div class="label">{label}</div>
</div>

<style>
  .stat { display: flex; flex-direction: column; }
  .value {
    font-family: var(--sf);
    font-size: var(--text-2xl);
    font-weight: 600;
    letter-spacing: -0.02em;
    line-height: 1;
  }
  .label {
    font-size: var(--text-xs);
    letter-spacing: 0.12em;
    text-transform: uppercase;
    font-weight: 700;
    color: var(--tx3);
    margin-top: 4px;
  }
</style>
