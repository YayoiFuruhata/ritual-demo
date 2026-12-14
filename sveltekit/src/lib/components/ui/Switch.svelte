<script lang="ts">
	export interface SwitchOption {
		id: string;
		label: string;
	}

	let {
		options,
		value,
		onchange,
		class: extraClass = ''
	}: {
		options: (string | SwitchOption)[];
		value: string;
		onchange?: (id: string) => void;
		class?: string;
	} = $props();

	function getId(o: string | SwitchOption): string {
		return typeof o === 'string' ? o : o.id;
	}
	function getLabel(o: string | SwitchOption): string {
		return typeof o === 'string' ? o : o.label;
	}
</script>

<div data-testid="ui-switch" class="switch-track {extraClass}" role="group">
	{#each options as opt (getId(opt))}
		{@const id = getId(opt)}
		{@const on = id === value}
		<button
			type="button"
			class="switch-opt"
			class:active={on}
			aria-pressed={on}
			onclick={() => onchange?.(id)}>{getLabel(opt)}</button
		>
	{/each}
</div>

<style>
	.switch-track {
		display: inline-flex;
		gap: var(--space-0-5);
		background: var(--bg2);
		box-shadow: inset 0 0 0 0.5px var(--bd);
		border-radius: var(--radius-md);
		padding: var(--space-0-5);
	}
	.switch-opt {
		background: transparent;
		border: 0.5px solid transparent;
		border-radius: var(--radius-sm);
		color: var(--tx3);
		font-size: 11.5px;
		font-weight: 500;
		padding: var(--space-1) var(--space-2-5);
		cursor: pointer;
		text-transform: capitalize;
		transition: all 0.12s ease;
		white-space: nowrap;
	}
	.switch-opt:hover:not(.active) {
		color: var(--tx2);
		background: color-mix(in srgb, var(--bg3) 55%, transparent);
	}
	.switch-opt.active {
		background: var(--bg3);
		border-color: var(--bd2);
		color: var(--tx);
		font-weight: 600;
		box-shadow: 0 1px 3px rgba(22, 18, 12, 0.1);
	}
	.switch-opt:focus-visible {
		outline: 2px solid var(--g400);
		outline-offset: 1px;
	}
	@media (prefers-reduced-motion: reduce) {
		.switch-opt {
			transition: none;
		}
	}
</style>
