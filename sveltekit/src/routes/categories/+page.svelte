<script lang="ts">
	import { appState } from '$lib/stores';
	import type { Category } from '$lib/types/domain';
	import Button from '$lib/components/ui/Button.svelte';
	import Card from '$lib/components/ui/Card.svelte';
	import CardHead from '$lib/components/ui/CardHead.svelte';
	import Field from '$lib/components/ui/Field.svelte';
	import IconButton from '$lib/components/ui/IconButton.svelte';
	import Input from '$lib/components/ui/Input.svelte';
	import Select from '$lib/components/ui/Select.svelte';

	// Constants matching vanilla JS src/constants/core.js
	const CATCOLS = [
		'#639922',
		'#1D9E75',
		'#378ADD',
		'#7F77DD',
		'#D4537E',
		'#D85A30',
		'#BA7517'
	] as const;

	const CATCOL_NAMES: Record<string, string> = {
		'#639922': 'Green',
		'#1D9E75': 'Teal',
		'#378ADD': 'Blue',
		'#7F77DD': 'Purple',
		'#D4537E': 'Pink',
		'#D85A30': 'Red',
		'#BA7517': 'Amber'
	};

	// Reactive derivations
	const categories = $derived(appState.cats);

	// Local state for new category form
	let newCatName = $state('');
	let newCatColorIdx = $state(0);

	// Generate unique ID
	function generateId(): string {
		return 'c' + Date.now().toString(36);
	}

	// Category CRUD operations
	function updateCategoryName(idx: number, name: string): void {
		const cat = appState.cats[idx];
		if (!cat) return;
		const trimmed = name.trim();
		if (!trimmed) return;
		const isDuplicate = appState.cats.some((c, i) => i !== idx && c.name.toLowerCase() === trimmed.toLowerCase());
		if (isDuplicate) return;

		// Clone array, update item, reassign
		const updated = [...appState.cats];
		const updatedCat = updated[idx];
		if (updatedCat) {
			updatedCat.name = trimmed;
			appState.cats = updated;
		}
	}

	function updateCategoryColor(idx: number, color: string): void {
		const cat = appState.cats[idx];
		if (!cat) return;

		const updated = [...appState.cats];
		const updatedCat = updated[idx];
		if (updatedCat) {
			updatedCat.color = color;
			appState.cats = updated;
		}
	}

	function deleteCategory(idx: number): void {
		const cat = appState.cats[idx];
		if (!cat) return;

		if (!confirm('Delete this category? Habits and goals will remain but become uncategorized.')) {
			return;
		}

		const catId = cat.id;

		// Remove category reference from habits
		appState.habits = appState.habits.map((h) => ({
			...h,
			category: h.category === catId ? '' : h.category
		}));

		// Remove category reference from goals
		appState.goals = appState.goals.map((g) => ({
			...g,
			category: g.category === catId ? '' : g.category
		}));

		// Remove category
		appState.cats = appState.cats.filter((_, i) => i !== idx);
	}

	function createCategory(): void {
		const name = newCatName.trim();
		if (!name) return;
		const isDuplicate = appState.cats.some((c) => c.name.toLowerCase() === name.toLowerCase());
		if (isDuplicate) { alert(`Category "${name}" already exists.`); return; }

		const color = CATCOLS[newCatColorIdx] ?? CATCOLS[0];

		const newCat: Category = {
			id: generateId(),
			name,
			color
		};

		appState.cats = [...appState.cats, newCat];
		newCatName = '';
	}

	function handleNameInput(event: Event, idx: number): void {
		const input = event.target as HTMLInputElement;
		updateCategoryName(idx, input.value);
	}

	function handleColorChange(event: Event, idx: number): void {
		const select = event.target as HTMLSelectElement;
		updateCategoryColor(idx, select.value);
	}
</script>

<svelte:head>
	<title>Ritual — Categories</title>
</svelte:head>

<div class="categories-page">
	<header class="categories-header">
		<CardHead eyebrow="ADMIN" title="Categories" />
		<p class="categories-lead">
			Group habits and goals by theme. Categories also power the “By category” views elsewhere in Ritual.
		</p>
	</header>

	{#if categories.length === 0}
		<Card padding={20} class="categories-empty-card">
			<p class="categories-empty">No categories yet. Add one below to start grouping habits and goals.</p>
		</Card>
	{:else}
		<div class="categories-list" role="list">
			{#each categories as cat, idx (cat.id)}
				<Card padding={14} class="categories-row">
					<div class="categories-row-inner" role="listitem">
						<span class="categories-swatch" style:background={cat.color} aria-hidden="true"></span>
						<div class="categories-name-field">
							<Input
								value={cat.name}
								aria-label="Category name"
								onchange={(e: Event) => handleNameInput(e, idx)}
							/>
						</div>
						<div class="categories-color-field">
							<Select
								value={cat.color}
								aria-label="Category color"
								onchange={(e: Event) => handleColorChange(e, idx)}
							>
							{#each CATCOLS as col (col)}
								<option value={col}>{CATCOL_NAMES[col] ?? col}</option>
							{/each}
							</Select>
						</div>
						<IconButton title="Delete category" onclick={() => deleteCategory(idx)}>✕</IconButton>
					</div>
				</Card>
			{/each}
		</div>
	{/if}

	<Card padding={20} class="categories-add-card">
		<CardHead title="Add category" />
		<div class="categories-add-form">
			<Field label="Name">
				<Input
					id="newcat-name"
					bind:value={newCatName}
					placeholder="e.g. Health, Career, Relationships"
				/>
			</Field>

			<Field label="Color">
				<div class="categories-palette" role="group" aria-label="Category color">
					{#each CATCOLS as col, i (i)}
						<button
							type="button"
							class="categories-palette-swatch"
							class:categories-palette-swatch--on={i === newCatColorIdx}
							style:background={col}
							onclick={() => (newCatColorIdx = i)}
							aria-label="Select {CATCOL_NAMES[col] ?? col}"
							aria-pressed={i === newCatColorIdx}
						></button>
					{/each}
				</div>
			</Field>

			<div class="categories-add-actions">
				<Button kind="primary" size="md" onclick={createCategory}>+ New category</Button>
			</div>
		</div>
	</Card>
</div>

<style>
	.categories-page {
		max-width: 640px;
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
	}

	.categories-header {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.categories-lead {
		margin: 0;
		font-size: var(--text-sm-md);
		color: var(--tx2);
		line-height: var(--lh-normal);
		max-width: 52ch;
	}

	.categories-empty {
		margin: 0;
		font-size: var(--text-sm-md);
		color: var(--tx2);
		line-height: var(--lh-normal);
	}

	.categories-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.categories-row-inner {
		display: grid;
		grid-template-columns: auto 1fr minmax(7.5rem, 9rem) auto;
		align-items: center;
		gap: var(--space-3);
	}

	.categories-swatch {
		width: 14px;
		height: 14px;
		border-radius: var(--radius-pill);
		border: 0.5px solid color-mix(in srgb, var(--tx) 12%, transparent);
		flex-shrink: 0;
	}

	.categories-name-field,
	.categories-color-field {
		min-width: 0;
	}

	.categories-palette {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	.categories-palette-swatch {
		width: 28px;
		height: 28px;
		border-radius: var(--radius-pill);
		border: 2px solid transparent;
		cursor: pointer;
		padding: 0;
		transition: transform 0.12s ease, box-shadow 0.12s ease;
	}

	.categories-palette-swatch:hover {
		transform: scale(1.06);
	}

	.categories-palette-swatch--on {
		border-color: var(--tx);
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--g500, #4f7f1c) 35%, transparent);
	}

	.categories-add-form {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.categories-add-actions {
		display: flex;
		justify-content: flex-start;
		padding-top: var(--space-1);
	}

	@media (max-width: 560px) {
		.categories-row-inner {
			grid-template-columns: auto 1fr auto;
			grid-template-rows: auto auto;
		}

		.categories-color-field {
			grid-column: 1 / -1;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.categories-palette-swatch {
			transition: none;
		}
	}
</style>
