<script lang="ts">
	export interface TabItem {
		id: string;
		label: string;
		count?: number;
	}

	let {
		tabs,
		value,
		onchange,
		class: extraClass = ''
	}: {
		tabs: TabItem[];
		value: string;
		onchange?: (id: string) => void;
		class?: string;
	} = $props();

	function handleKeyDown(e: KeyboardEvent, idx: number) {
		if (e.key === 'ArrowRight') {
			e.preventDefault();
			onchange?.(tabs[(idx + 1) % tabs.length].id);
		} else if (e.key === 'ArrowLeft') {
			e.preventDefault();
			onchange?.(tabs[(idx - 1 + tabs.length) % tabs.length].id);
		} else if (e.key === 'Home') {
			e.preventDefault();
			onchange?.(tabs[0].id);
		} else if (e.key === 'End') {
			e.preventDefault();
			onchange?.(tabs[tabs.length - 1].id);
		}
	}
</script>

<div data-testid="ui-tabs" class="tabs-rail {extraClass}" role="tablist">
	{#each tabs as tab, idx (tab.id)}
		{@const on = tab.id === value}
		<button
			type="button"
			role="tab"
			aria-selected={on}
			tabindex={on ? 0 : -1}
			class="tab-btn"
			class:active={on}
			onclick={() => onchange?.(tab.id)}
			onkeydown={(e) => handleKeyDown(e, idx)}
		>
			<span class="tab-inner">
				{tab.label}
				{#if tab.count != null && tab.count > 0}
					<span class="tab-count">{tab.count}</span>
				{/if}
			</span>
			<span class="tab-underline" aria-hidden="true"></span>
		</button>
	{/each}
</div>

<style>
	.tabs-rail {
		display: flex;
		gap: var(--space-1);
		align-items: stretch;
		box-shadow: inset 0 -1px 0 var(--bd);
	}
	.tab-btn {
		background: none;
		border: none;
		padding: 0;
		cursor: pointer;
		position: relative;
		display: flex;
		flex-direction: column;
		flex-shrink: 0;
	}
	.tab-btn:focus-visible {
		outline: 2px solid var(--g400);
		outline-offset: -2px;
		border-radius: var(--radius-sm) var(--radius-sm) 0 0;
	}
	.tab-inner {
		color: var(--tx2);
		background: transparent;
		border-radius: var(--radius-sm) var(--radius-sm) 0 0;
		font-size: var(--text-sm-md);
		font-weight: 500;
		letter-spacing: 0.01em;
		line-height: 1.2;
		padding: var(--space-2) var(--space-3) 9px;
		display: inline-flex;
		gap: var(--space-1-5);
		align-items: baseline;
		transition:
			color 0.12s ease,
			background 0.12s ease;
		white-space: nowrap;
	}
	.tab-btn:hover:not(.active) .tab-inner {
		color: var(--tx);
		background: var(--bg2);
	}
	.tab-btn.active .tab-inner {
		color: var(--tx);
		font-weight: 600;
	}
	.tab-count {
		font-size: var(--text-2xs);
		font-weight: 600;
		color: var(--tx3);
		font-variant-numeric: tabular-nums;
	}
	.tab-btn.active .tab-count {
		color: var(--tx2);
	}
	.tab-underline {
		position: absolute;
		left: var(--space-1-5);
		right: var(--space-1-5);
		bottom: 0;
		height: 2px;
		border-radius: var(--radius-xs);
		background: transparent;
		transition: background 0.12s ease;
	}
	.tab-btn.active .tab-underline {
		background: var(--g400);
	}
	@media (prefers-reduced-motion: reduce) {
		.tab-inner,
		.tab-underline {
			transition: none;
		}
	}
</style>
