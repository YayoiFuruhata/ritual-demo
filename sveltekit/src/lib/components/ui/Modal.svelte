<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		open = false,
		title,
		subtitle,
		size = 'md',
		onclose,
		children,
		footer,
		danger
	}: {
		open?: boolean;
		title?: string;
		subtitle?: string;
		size?: 'sm' | 'md' | 'lg';
		onclose?: () => void;
		children: Snippet;
		footer?: Snippet;
		danger?: Snippet;
	} = $props();

	const widths = { sm: 420, md: 620, lg: 760 } as const;

	let panelEl = $state<HTMLDivElement | null>(null);

	$effect(() => {
		if (!open) return;
		// Defer so the dialog node exists before focus moves into it.
		queueMicrotask(() => panelEl?.focus());
	});

	$effect(() => {
		if (!open) return;
		function handleKey(e: KeyboardEvent) {
			if (e.key === 'Escape') onclose?.();
		}
		window.addEventListener('keydown', handleKey);
		return () => window.removeEventListener('keydown', handleKey);
	});

	function handleOverlayClick(e: MouseEvent) {
		if (e.target === e.currentTarget) onclose?.();
	}
</script>

{#if open}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="modal-overlay" onclick={handleOverlayClick}>
		<div
			data-testid="ui-modal"
			bind:this={panelEl}
			class="modal-panel"
			role="dialog"
			aria-modal="true"
			aria-labelledby={title ? 'modal-title' : undefined}
			style:max-width="{widths[size]}px"
			tabindex="-1"
			onclick={(e) => e.stopPropagation()}
		>
			{#if title}
				<div class="modal-header">
					<div class="modal-header__text">
						<h2 id="modal-title" class="modal-title" style:font-family="var(--sf)">{title}</h2>
						{#if subtitle}<p class="modal-subtitle">{subtitle}</p>{/if}
					</div>
					<button type="button" class="modal-close" aria-label="Close" onclick={() => onclose?.()}
						>×</button
					>
				</div>
			{/if}
			<div class="modal-body">
				{@render children()}
			</div>
			{#if footer || danger}
				<div class="modal-footer">
					{#if danger}{@render danger()}{/if}
					<div class="modal-footer__actions">
						{#if footer}{@render footer()}{/if}
					</div>
				</div>
			{/if}
		</div>
	</div>
{/if}

<style>
	.modal-overlay {
		position: fixed;
		inset: 0;
		z-index: 100;
		background: rgba(18, 15, 10, 0.46);
		backdrop-filter: blur(14px);
		-webkit-backdrop-filter: blur(14px);
		display: flex;
		align-items: center;
		justify-content: center;
		padding: var(--space-5);
	}
	.modal-panel {
		background: var(--bg-elev);
		border: 0.5px solid var(--bd2);
		border-radius: var(--radius-2xl);
		width: 100%;
		max-height: 86vh;
		display: flex;
		flex-direction: column;
		box-shadow: var(--shadow-md);
		overflow: hidden;
		outline: none;
	}
	.modal-header {
		display: flex;
		align-items: flex-start;
		gap: var(--space-3);
		padding: var(--space-5) 22px 14px;
		border-bottom: 0.5px solid var(--bd);
		flex-shrink: 0;
	}
	.modal-header__text {
		flex: 1;
		min-width: 0;
	}
	.modal-title {
		margin: 0;
		font-size: var(--text-2xl);
		font-weight: 600;
		letter-spacing: -0.02em;
		color: var(--tx);
	}
	.modal-subtitle {
		margin: var(--space-1) 0 0;
		font-size: var(--text-xs);
		color: var(--tx2);
	}
	.modal-close {
		width: 32px;
		height: 32px;
		border-radius: var(--radius-sm);
		border: 0.5px solid transparent;
		background: transparent;
		color: var(--tx3);
		font-size: var(--text-xl);
		line-height: 1;
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		transition: all 0.12s ease;
	}
	.modal-close:hover {
		background: var(--bg2);
		color: var(--tx2);
	}
	.modal-close:focus-visible {
		outline: 2px solid var(--g400);
		outline-offset: 1px;
	}
	.modal-body {
		padding: var(--space-4) 22px;
		overflow-y: auto;
		flex: 1;
		min-height: 0;
	}
	.modal-footer {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding: var(--space-3-5) 22px;
		border-top: 0.5px solid var(--bd);
		background: var(--bg-soft);
		flex-shrink: 0;
	}
	.modal-footer__actions {
		margin-left: auto;
		display: flex;
		gap: var(--space-2);
	}
	@media (prefers-reduced-motion: reduce) {
		.modal-close {
			transition: none;
		}
	}
</style>
