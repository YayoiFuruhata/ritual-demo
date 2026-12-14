<script lang="ts">
interface ChecklistItem {
	id: string;
	text: string;
	done: boolean;
}
interface Checklist {
	id: string;
	name: string;
	items: ChecklistItem[];
}

const STORAGE_KEY = 'ritual_checklists';

function generateId() {
	return `cl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

// Focus action used in place of the deprecated `autofocus` attribute
// (which Svelte warns about for accessibility reasons).
function focusOnMount(node: HTMLInputElement) {
	queueMicrotask(() => node.focus());
}

function defaultLists(): Checklist[] {
	return [{ id: 'cl-groceries', name: '🛒 Groceries', items: [] }];
}

function load(): Checklist[] {
	if (typeof localStorage === 'undefined') return defaultLists();
	try {
		const s = localStorage.getItem(STORAGE_KEY);
		return s ? JSON.parse(s) : defaultLists();
	} catch {
		return defaultLists();
	}
}

let lists = $state<Checklist[]>(load());
// svelte-ignore state_referenced_locally
let activeId = $state(lists[0]?.id ?? '');
let newItemText = $state('');
let addingList = $state(false);
let newListName = $state('');
let collapsed = $state(false);
let editingListId = $state<string | null>(null);
let editListName = $state('');

const activeList = $derived(lists.find((l) => l.id === activeId) ?? lists[0]);
const pendingCount = $derived(activeList?.items.filter((i) => !i.done).length ?? 0);
const doneCount = $derived(activeList?.items.filter((i) => i.done).length ?? 0);

function save() {
	if (typeof localStorage !== 'undefined') {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(lists));
	}
}

function addItem() {
	const text = newItemText.trim();
	if (!text || !activeList) return;
	const list = lists.find((l) => l.id === activeId);
	if (!list) return;
	list.items = [...list.items, { id: generateId(), text, done: false }];
	lists = [...lists];
	newItemText = '';
	save();
}

function toggleItem(listId: string, itemId: string) {
	const list = lists.find((l) => l.id === listId);
	if (!list) return;
	const item = list.items.find((i) => i.id === itemId);
	if (!item) return;
	item.done = !item.done;
	lists = [...lists];
	save();
}

function removeItem(listId: string, itemId: string) {
	const list = lists.find((l) => l.id === listId);
	if (!list) return;
	list.items = list.items.filter((i) => i.id !== itemId);
	lists = [...lists];
	save();
}

function clearDone(listId: string) {
	const list = lists.find((l) => l.id === listId);
	if (!list) return;
	list.items = list.items.filter((i) => !i.done);
	lists = [...lists];
	save();
}

function addList() {
	const name = newListName.trim();
	if (!name) return;
	const newList: Checklist = { id: generateId(), name, items: [] };
	lists = [...lists, newList];
	activeId = newList.id;
	newListName = '';
	addingList = false;
	save();
}

function removeList(listId: string) {
	if (lists.length <= 1) return;
	lists = lists.filter((l) => l.id !== listId);
	if (activeId === listId) activeId = lists[0]?.id ?? '';
	save();
}

function startEditListName(list: Checklist) {
	editingListId = list.id;
	editListName = list.name;
}

function saveListName() {
	const name = editListName.trim();
	if (!name || !editingListId) {
		editingListId = null;
		return;
	}
	const list = lists.find((l) => l.id === editingListId);
	if (list) {
		list.name = name;
		lists = [...lists];
		save();
	}
	editingListId = null;
}
</script>

<section class="su-cl-root" aria-label="Checklists">
	<div
		class="su-cl-toolbar"
		role="button"
		tabindex="0"
		onclick={() => (collapsed = !collapsed)}
		onkeydown={(e) => {
			if (e.key === 'Enter' || e.key === ' ') collapsed = !collapsed;
		}}
	>
		<span class="su-cl-toolbar-meta">
			{#if activeList}
				<span class="su-cl-active-name">{activeList.name}</span>
			{/if}
			{#if pendingCount > 0}
				<span class="su-cl-badge">{pendingCount}</span>
			{/if}
		</span>
		<span class="su-cl-chevron" class:open={!collapsed} aria-hidden="true">›</span>
	</div>

	{#if !collapsed}
		<!-- List tabs -->
		<div class="su-cl-tabs" role="tablist">
			{#each lists as list (list.id)}
				<button
					class="su-cl-tab"
					class:su-cl-tab--active={list.id === activeId}
					role="tab"
					aria-selected={list.id === activeId}
					onclick={() => (activeId = list.id)}
				>
					{list.name}
				</button>
			{/each}
			<button
				class="su-cl-tab su-cl-tab--new"
				onclick={() => (addingList = !addingList)}
				title="New list"
				aria-label="Create new list"
			>＋</button>
		</div>

		{#if addingList}
			<div class="su-cl-new-list-row">
				<input
					class="su-cl-input"
					type="text"
					placeholder="List name…"
					bind:value={newListName}
					onkeydown={(e) => {
						if (e.key === 'Enter') addList();
						if (e.key === 'Escape') { addingList = false; newListName = ''; }
					}}
					use:focusOnMount
				/>
				<button class="su-cl-btn-primary" onclick={addList}>Add</button>
				<button class="su-cl-btn-ghost" onclick={() => { addingList = false; newListName = ''; }} aria-label="Cancel">✕</button>
			</div>
		{/if}

		{#if activeList}
			<!-- Active list name + actions -->
			<div class="su-cl-list-meta">
				{#if editingListId === activeList.id}
					<input
						class="su-cl-input su-cl-input--name"
						type="text"
						bind:value={editListName}
						onkeydown={(e) => {
							if (e.key === 'Enter') saveListName();
							if (e.key === 'Escape') editingListId = null;
						}}
						use:focusOnMount
					/>
					<button class="su-cl-btn-primary" onclick={saveListName}>Save</button>
				{:else}
					<div class="su-cl-list-actions">
						<button class="su-cl-action-btn" onclick={() => startEditListName(activeList)} title="Rename list" aria-label="Rename list">✎</button>
						{#if lists.length > 1}
							<button class="su-cl-action-btn su-cl-action-btn--danger" onclick={() => removeList(activeList.id)} title="Delete list" aria-label="Delete list">🗑</button>
						{/if}
					</div>
				{/if}
			</div>

			<!-- Items -->
			<div class="su-cl-items">
				{#each activeList.items.filter((i) => !i.done) as item (item.id)}
					<div class="su-cl-item">
						<button
							class="su-cl-chk"
							onclick={() => toggleItem(activeList.id, item.id)}
							aria-label="Complete {item.text}"
						></button>
						<span class="su-cl-item-text">{item.text}</span>
						<button class="su-cl-item-remove" onclick={() => removeItem(activeList.id, item.id)} aria-label="Remove {item.text}">✕</button>
					</div>
				{/each}

				{#if doneCount > 0}
					<div class="su-cl-done-section">
						<span class="su-cl-done-label">Completed ({doneCount})</span>
						{#each activeList.items.filter((i) => i.done) as item (item.id)}
							<div class="su-cl-item su-cl-item--done">
								<button
									class="su-cl-chk su-cl-chk--done"
									onclick={() => toggleItem(activeList.id, item.id)}
									aria-label="Uncheck {item.text}"
								>✓</button>
								<span class="su-cl-item-text">{item.text}</span>
								<button class="su-cl-item-remove" onclick={() => removeItem(activeList.id, item.id)} aria-label="Remove {item.text}">✕</button>
							</div>
						{/each}
						<button class="su-cl-clear-done" onclick={() => clearDone(activeList.id)}>
							Clear {doneCount} completed
						</button>
					</div>
				{/if}

				{#if activeList.items.length === 0}
					<p class="su-cl-empty">Nothing on this list yet — add something below.</p>
				{/if}
			</div>

			<!-- Add item -->
			<div class="su-cl-add-row">
				<input
					class="su-cl-input"
					type="text"
					placeholder="Add an item…"
					bind:value={newItemText}
					onkeydown={(e) => {
						if (e.key === 'Enter') addItem();
					}}
				/>
				<button class="su-cl-btn-primary" onclick={addItem}>Add</button>
			</div>
		{/if}
	{/if}
</section>

<style>
.su-cl-root {
	display: flex;
	flex-direction: column;
	gap: var(--space-2);
	margin-top: calc(-1 * var(--space-1));
}

.su-cl-toolbar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--space-2);
	min-height: var(--space-4);
	cursor: pointer;
	user-select: none;
	padding: var(--space-1) var(--space-2);
	background: color-mix(in srgb, var(--bg3) 55%, transparent);
	border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
	border-radius: var(--radius-sm);
	transition: background 0.12s ease, border-color 0.12s ease;
}

.su-cl-toolbar:hover {
	background: color-mix(in srgb, var(--bg3) 70%, transparent);
	border-color: color-mix(in srgb, var(--g400) 35%, var(--bd));
}

.su-cl-toolbar-meta {
	display: flex;
	align-items: center;
	gap: var(--space-2);
	min-width: 0;
}

.su-cl-active-name {
	font-size: var(--text-sm);
	font-weight: 600;
	color: var(--tx);
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}

.su-cl-chevron {
	font-size: var(--text-lg);
	color: var(--tx3);
	transition: transform 0.15s ease;
	line-height: 1;
}

.su-cl-chevron.open {
	transform: rotate(90deg);
}

.su-cl-badge {
	background: color-mix(in srgb, var(--g400) 18%, var(--bg3));
	color: var(--tx);
	border: 0.5px solid color-mix(in srgb, var(--g400) 35%, var(--bd));
	font-size: var(--text-xs);
	font-weight: 700;
	padding: 1px var(--space-1-5);
	border-radius: var(--radius-pill);
	min-width: 18px;
	text-align: center;
}
.su-cl-tabs {
	display: flex;
	flex-wrap: wrap;
	gap: var(--space-1);
	padding: 0;
	margin: 0;
}
.su-cl-tab {
	background: color-mix(in srgb, var(--bg3) 55%, transparent);
	border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
	border-radius: var(--radius-sm);
	color: var(--tx2);
	font-size: var(--text-xs);
	font-weight: 600;
	padding: var(--space-1) var(--space-2);
	cursor: pointer;
	white-space: nowrap;
	transition: color 0.12s, border-color 0.12s, background 0.12s;
	font-family: inherit;
}
.su-cl-tab:hover {
	color: var(--tx);
	background: color-mix(in srgb, var(--bg3) 70%, transparent);
}
.su-cl-tab--active {
	color: var(--tx);
	border-color: color-mix(in srgb, var(--g400) 45%, var(--bd));
	background: color-mix(in srgb, var(--g400) 12%, var(--bg3));
}
.su-cl-tab--new {
	color: var(--tx3);
	font-size: var(--text-base);
	font-weight: 400;
	padding: var(--space-1) var(--space-2);
}
.su-cl-tab--new:hover {
	color: var(--tx);
	border-color: color-mix(in srgb, var(--g400) 35%, var(--bd));
}
.su-cl-new-list-row {
	display: flex;
	gap: var(--space-1);
	padding: 0;
	align-items: center;
}
.su-cl-list-meta {
	display: flex;
	align-items: center;
	justify-content: flex-end;
	padding: 0;
	min-height: var(--space-4);
}
.su-cl-list-actions { display: flex; gap: var(--space-1); }
.su-cl-action-btn {
	background: color-mix(in srgb, var(--bg3) 55%, transparent);
	border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
	color: var(--tx3);
	font-size: var(--text-xs);
	cursor: pointer;
	padding: var(--space-1) var(--space-1-5);
	border-radius: var(--radius-sm);
	transition: color 0.12s, background 0.12s, border-color 0.12s;
	font-family: inherit;
}
.su-cl-action-btn:hover {
	color: var(--tx);
	background: color-mix(in srgb, var(--bg3) 70%, transparent);
	border-color: color-mix(in srgb, var(--g400) 35%, var(--bd));
}
.su-cl-action-btn--danger:hover { color: var(--r400); border-color: color-mix(in srgb, var(--r400) 35%, var(--bd)); }
.su-cl-items {
	display: flex;
	flex-direction: column;
	gap: var(--space-1);
	padding: 0;
}
.su-cl-item {
	display: flex;
	align-items: center;
	gap: var(--space-2);
	padding: var(--space-2) var(--space-2-5);
	border: 0.5px solid transparent;
	border-radius: var(--radius-sm);
	background: color-mix(in srgb, var(--bg3) 55%, transparent);
	transition: background 0.12s ease, border-color 0.12s ease;
}
.su-cl-item:hover {
	background: color-mix(in srgb, var(--bg3) 70%, transparent);
	border-color: color-mix(in srgb, var(--bd) 80%, transparent);
}
.su-cl-item--done { opacity: 0.75; }
.su-cl-chk {
	width: 16px;
	height: 16px;
	flex-shrink: 0;
	border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
	border-radius: var(--radius-sm);
	background: color-mix(in srgb, var(--bg) 94%, transparent);
	cursor: pointer;
	font-size: var(--text-xs);
	display: flex;
	align-items: center;
	justify-content: center;
	transition: border-color 0.12s, background 0.12s;
	font-family: inherit;
	padding: 0;
}
.su-cl-chk:hover { border-color: color-mix(in srgb, var(--g400) 45%, var(--bd)); }
.su-cl-chk--done {
	background: color-mix(in srgb, var(--g400) 55%, transparent);
	border-color: color-mix(in srgb, var(--g400) 55%, var(--bd));
	color: var(--tx);
}
.su-cl-item-text {
	flex: 1;
	font-size: var(--text-sm);
	color: var(--tx1);
	line-height: 1.35;
}
.su-cl-item--done .su-cl-item-text { text-decoration: line-through; color: var(--tx3); }
.su-cl-item-remove {
	background: color-mix(in srgb, var(--bg3) 55%, transparent);
	border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
	border-radius: var(--radius-sm);
	color: var(--tx3);
	font-size: var(--text-xs);
	cursor: pointer;
	padding: 2px var(--space-1);
	opacity: 0;
	transition: opacity 0.12s, color 0.12s, border-color 0.12s;
	line-height: 1;
	font-family: inherit;
}
.su-cl-item:hover .su-cl-item-remove { opacity: 1; }
.su-cl-item-remove:hover { color: var(--r400); border-color: color-mix(in srgb, var(--r400) 35%, var(--bd)); }
.su-cl-done-section {
	margin-top: var(--space-1);
	display: flex;
	flex-direction: column;
	gap: var(--space-1);
}
.su-cl-done-label {
	font-size: var(--text-xs);
	color: var(--tx3);
	font-weight: 600;
	text-transform: uppercase;
	letter-spacing: 0.04em;
	padding: var(--space-1) 0;
}
.su-cl-clear-done {
	background: color-mix(in srgb, var(--bg3) 55%, transparent);
	border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
	border-radius: var(--radius-sm);
	color: var(--tx3);
	font-size: var(--text-xs);
	cursor: pointer;
	padding: var(--space-1) var(--space-2);
	text-align: left;
	transition: color 0.12s, border-color 0.12s;
	font-family: inherit;
	align-self: flex-start;
}
.su-cl-clear-done:hover {
	color: var(--r400);
	border-color: color-mix(in srgb, var(--r400) 35%, var(--bd));
}
.su-cl-empty {
	font-size: var(--text-sm);
	color: var(--tx3);
	margin: 0;
	font-style: normal;
	padding: var(--space-3) var(--space-3-5);
	background: color-mix(in srgb, var(--bg3) 55%, transparent);
	border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
	border-radius: var(--radius-sm);
	line-height: 1.45;
}
.su-cl-add-row {
	display: flex;
	gap: var(--space-1);
	padding: 0;
	margin-top: var(--space-1);
}
.su-cl-input {
	flex: 1;
	background: color-mix(in srgb, var(--bg) 94%, transparent);
	color: var(--tx1);
	border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
	border-radius: var(--radius-sm);
	padding: var(--space-1-5) var(--space-2);
	font-size: var(--text-sm);
	font-family: inherit;
	outline: none;
}
.su-cl-input:focus {
	border-color: color-mix(in srgb, var(--g400) 45%, var(--bd));
	background: color-mix(in srgb, var(--bg3) 55%, transparent);
}
.su-cl-input--name { font-weight: 600; }
.su-cl-btn-primary {
	background: color-mix(in srgb, var(--g400) 14%, var(--bg3));
	color: var(--tx);
	border: 0.5px solid color-mix(in srgb, var(--g400) 45%, var(--bd));
	border-radius: var(--radius-sm);
	padding: var(--space-1-5) var(--space-2-5);
	font-size: var(--text-xs);
	font-weight: 600;
	cursor: pointer;
	white-space: nowrap;
	flex-shrink: 0;
	transition: background 0.12s, border-color 0.12s;
	font-family: inherit;
}
.su-cl-btn-primary:hover {
	background: color-mix(in srgb, var(--g400) 22%, var(--bg3));
	border-color: color-mix(in srgb, var(--g400) 55%, var(--bd));
}
.su-cl-btn-ghost {
	background: color-mix(in srgb, var(--bg3) 55%, transparent);
	border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
	color: var(--tx2);
	border-radius: var(--radius-sm);
	padding: var(--space-1) var(--space-1-5);
	font-size: var(--text-xs);
	cursor: pointer;
	flex-shrink: 0;
	transition: border-color 0.12s, color 0.12s, background 0.12s;
	font-family: inherit;
}
.su-cl-btn-ghost:hover {
	border-color: color-mix(in srgb, var(--g400) 35%, var(--bd));
	color: var(--tx1);
	background: color-mix(in srgb, var(--bg3) 70%, transparent);
}
</style>
