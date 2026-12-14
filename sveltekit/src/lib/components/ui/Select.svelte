<script lang="ts">
	import type { Snippet } from 'svelte';
	let {
		value = $bindable(''),
		children,
		...rest
	}: {
		value?: string;
		children: Snippet;
		[key: string]: unknown;
	} = $props();

	let focused = $state(false);
</script>

<select
	data-testid="ui-select"
	class="select"
	class:focused
	bind:value
	onfocus={() => (focused = true)}
	onblur={() => (focused = false)}
	{...rest}
>
	{@render children()}
</select>

<style>
	/* Chevron guardrail: always set background-size on the SVG data URL (12×8).
	   Omitting it lets WebKit treat the arrow as huge; never use text glyphs or native arrows. */
	.select {
		width: 100%;
		box-sizing: border-box;
		font-family: var(--ss);
		font-size: var(--text-sm-md);
		color: var(--tx);
		background-color: var(--bg3);
		border: 0.5px solid var(--bd);
		border-radius: var(--radius-md);
		padding: 9px var(--space-3);
		padding-right: 32px;
		outline: none;
		cursor: pointer;
		transition: all 0.12s ease;
		appearance: none;
		-webkit-appearance: none;
		-moz-appearance: none;
		background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8' fill='none'%3E%3Cpath d='M1 1l5 5 5-5' stroke='%235a5852' stroke-width='1.5' stroke-linecap='round'/%3E%3C/svg%3E");
		background-repeat: no-repeat;
		background-position: right 12px center;
		background-size: 12px 8px;
	}
	.select.focused,
	.select:focus {
		border-color: var(--g500, #4f7f1c);
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--g500, #4f7f1c) 22%, transparent);
	}
	@media (prefers-color-scheme: dark) {
		.select {
			color-scheme: dark;
			background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8' fill='none'%3E%3Cpath d='M1 1l5 5 5-5' stroke='%23b8b5ad' stroke-width='1.5' stroke-linecap='round'/%3E%3C/svg%3E");
		}
	}
	:global([data-theme='dark']) .select {
		color-scheme: dark;
		background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8' fill='none'%3E%3Cpath d='M1 1l5 5 5-5' stroke='%23b8b5ad' stroke-width='1.5' stroke-linecap='round'/%3E%3C/svg%3E");
	}
	@media (prefers-reduced-motion: reduce) {
		.select {
			transition: none;
		}
	}
</style>
