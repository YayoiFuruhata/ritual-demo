<script lang="ts">
  let {
    checked = $bindable(false),
    label,
    onchange,
  }: {
    checked?: boolean;
    label?: string;
    onchange?: (checked: boolean) => void;
  } = $props();

  function toggle() {
    checked = !checked;
    onchange?.(checked);
  }
</script>

<label data-testid="ui-checkbox" class="checkbox">
  <input type="checkbox" class="visually-hidden" bind:checked onchange={() => onchange?.(checked)} />
  <span class="box" class:checked aria-hidden="true">
    {#if checked}
      <span class="check"></span>
    {/if}
  </span>
  {#if label}
    <span class="lbl" class:done={checked}>{label}</span>
  {/if}
</label>

<style>
  .checkbox {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2-5);
    cursor: pointer;
    user-select: none;
  }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
  .box {
    width: 18px;
    height: 18px;
    border: 1.5px solid var(--tx2);
    border-radius: 5px;
    background: transparent;
    position: relative;
    flex-shrink: 0;
    transition: all 0.12s ease;
  }
  .box.checked {
    border-color: var(--g500, #4f7f1c);
    background: var(--g500, #4f7f1c);
  }
  .check {
    position: absolute;
    left: 5px;
    top: 2px;
    width: 4px;
    height: 8px;
    border: solid #fff;
    border-width: 0 2px 2px 0;
    transform: rotate(45deg);
  }
  .lbl {
    font-size: var(--text-sm-md);
    color: var(--tx);
  }
  .lbl.done {
    color: var(--tx3);
    text-decoration: line-through;
  }
  @media (prefers-reduced-motion: reduce) {
    .box { transition: none; }
  }
</style>
