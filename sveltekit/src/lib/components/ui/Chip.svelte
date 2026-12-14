<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { ChipTone } from './index.js';

	const CHIP_TONES = {
		green: { bg: '#e2eed0', fg: '#27450d' },
		teal: { bg: '#dff5ec', fg: '#0c6b4f' },
		amber: { bg: '#f8ebd8', fg: '#7a4a0a' },
		red: { bg: '#fce8e8', fg: '#9a2f2e' },
		blue: { bg: '#e3eefc', fg: '#0f4a85' },
		purple: { bg: '#eceafd', fg: '#4a42b0' },
		pink: { bg: '#f8e8ef', fg: '#9a3458' },
		fire: { bg: '#fde4d4', fg: '#8c3a1a' },
		warm: { bg: '#fdf3d8', fg: '#7a5010' },
		neutral: { bg: 'var(--bg2)', fg: 'var(--tx2)' }
	} as const;

	let {
		tone = 'neutral',
		children
	}: {
		tone?: ChipTone;
		children: Snippet;
	} = $props();

	let t = $derived(CHIP_TONES[tone] ?? CHIP_TONES.neutral);
</script>

<span data-testid="ui-chip" class="chip" style:background={t.bg} style:color={t.fg}>
	{@render children()}
</span>

<style>
	.chip {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		font-size: var(--text-2xs);
		font-weight: 600;
		padding: var(--space-1) var(--space-2-5);
		border-radius: var(--radius-pill);
		white-space: nowrap;
	}
</style>
