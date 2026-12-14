<script lang="ts">
	import type { Snippet } from 'svelte';
	let {
		kind = 'secondary',
		size = 'md',
		disabled = false,
		type = 'button',
		onclick,
		title,
		'aria-label': ariaLabel,
		class: extraClass = '',
		children
	}: {
		kind?: 'primary' | 'secondary' | 'ghost' | 'destructive' | 'bare';
		size?: 'sm' | 'md';
		disabled?: boolean;
		type?: 'button' | 'submit' | 'reset';
		onclick?: (e: MouseEvent) => void;
		title?: string;
		'aria-label'?: string;
		class?: string;
		children: Snippet;
	} = $props();
</script>

<button
	data-testid="ui-button"
	{type}
	{disabled}
	{title}
	aria-label={ariaLabel}
	class={kind === 'bare' ? extraClass : `btn btn-${kind} btn-${size} ${extraClass}`}
	{onclick}
>
	{@render children()}
</button>

<style>
	.btn {
		font-family: var(--ss);
		font-weight: 600;
		border-radius: var(--radius-md);
		border: 0.5px solid;
		cursor: pointer;
		transition: all 0.12s ease;
		display: inline-flex;
		align-items: center;
		gap: var(--space-1-5);
		white-space: nowrap;
	}
	.btn:active:not(:disabled) {
		transform: translateY(1px);
	}
	.btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	/* sizes */
	.btn-sm {
		font-size: var(--text-sm);
		padding: var(--space-1-5) var(--space-3);
	}
	.btn-md {
		font-size: var(--text-sm-md);
		padding: 9px var(--space-4);
	}

	/* primary */
	.btn-primary {
		background: var(--g500, #4f7f1c);
		color: #fff;
		border-color: var(--g500, #4f7f1c);
	}
	.btn-primary:hover:not(:disabled) {
		background: var(--g600, #2f5610);
		border-color: var(--g600, #2f5610);
		box-shadow: 0 2px 8px color-mix(in srgb, var(--g500, #4f7f1c) 22%, transparent);
	}

	/* secondary */
	.btn-secondary {
		background: var(--bg3);
		color: var(--tx2);
		border-color: var(--bd);
	}
	.btn-secondary:hover:not(:disabled) {
		background: var(--bg2);
		color: var(--tx);
	}

	/* ghost */
	.btn-ghost {
		background: transparent;
		color: var(--tx2);
		border-color: transparent;
	}
	.btn-ghost:hover:not(:disabled) {
		background: var(--bg2);
		color: var(--tx);
	}

	/* destructive */
	.btn-destructive {
		background: transparent;
		color: #9a2f2e;
		border-color: rgba(154, 47, 46, 0.3);
	}
	.btn-destructive:hover:not(:disabled) {
		background: #fce8e8;
	}

	@media (prefers-reduced-motion: reduce) {
		.btn {
			transition: none;
		}
		.btn:active:not(:disabled) {
			transform: none;
		}
	}
</style>
