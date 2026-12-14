<script lang="ts">
	const MOODS = [
		{ v: 5, e: '😄', lb: 'Great', c: '#18976f' },
		{ v: 4, e: '🙂', lb: 'Good', c: '#4f7f1c' },
		{ v: 3, e: '😐', lb: 'Okay', c: '#a86812' },
		{ v: 2, e: '😔', lb: 'Low', c: '#c94d78' },
		{ v: 1, e: '😞', lb: 'Rough', c: '#9a2f2e' }
	] as const;

	let {
		value = $bindable<number | null>(null),
		onchange,
		compact = false
	}: {
		value?: number | null;
		onchange?: (v: number) => void;
		compact?: boolean;
	} = $props();

	function select(v: number) {
		value = v;
		onchange?.(v);
	}
</script>

<div data-testid="ui-emoji-mood" class="emoji-mood-grid" class:compact>
	{#each MOODS as m (m.v)}
		{@const on = value === m.v}
		<button
			type="button"
			class="emoji-mood-btn"
			class:active={on}
			style:--mc={m.c}
			onclick={() => select(m.v)}
		>
			<span class="emoji-mood-emoji">{m.e}</span>
			<span class="emoji-mood-lbl" style:font-family="var(--sf)">{m.lb}</span>
		</button>
	{/each}
</div>

<style>
	.emoji-mood-grid {
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		gap: var(--space-1-5);
		width: 100%;
	}
	.emoji-mood-btn {
		box-sizing: border-box;
		width: 100%;
		min-width: 0;
		background: var(--bg3);
		color: var(--tx2);
		border: 0.5px solid var(--bd);
		border-radius: var(--radius-xl);
		padding: var(--space-4) var(--space-2);
		cursor: pointer;
		transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease, box-shadow 0.12s ease;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--space-1-5);
	}
	.emoji-mood-btn.active {
		background: var(--mc);
		color: #fff;
		border-color: var(--mc);
		box-shadow: 0 4px 14px rgba(0, 0, 0, 0.06);
	}
	.emoji-mood-emoji {
		font-size: var(--text-2xl);
		line-height: 1;
	}
	.emoji-mood-lbl {
		font-weight: 600;
		font-size: var(--text-sm);
		line-height: 1.2;
	}

	/* compact variant */
	.emoji-mood-grid.compact {
		gap: var(--space-1);
	}
	.emoji-mood-grid.compact .emoji-mood-btn {
		border-radius: var(--radius-md);
		padding: var(--space-1-5) var(--space-1);
		gap: var(--space-1);
	}
	.emoji-mood-grid.compact .emoji-mood-emoji {
		font-size: var(--text-lg);
	}
	.emoji-mood-grid.compact .emoji-mood-lbl {
		font-size: var(--text-2xs);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 100%;
	}
	@media (prefers-reduced-motion: reduce) {
		.emoji-mood-btn {
			transition: none;
		}
	}
</style>
