<!--
  SummaryInbox.svelte — Inbox widget for the Summary page (ql5n)
  Shows people with pending/overdue responses, derived reactively from appState.
-->
<script lang="ts">
	import { appState } from '$lib/stores';
	import { extractInboxItems } from '$lib/features/inbox';
	import type { InboxItem } from '$lib/types/domain';
	import type { Person, TextEntry } from '$lib/types';

	/** Maximum items to show before "show more" is revealed. */
	const PREVIEW_LIMIT = 5;

	let showAll = $state(false);
	let quickAddOpen = $state(false);
	let quickPerson = $state('');
	let quickPersonIds = $state<string[]>([]);
	let quickNote = $state('');
	let quickDate = $state('');
	let quickTime = $state('');
	/** Locally dismissed people IDs (session-only snooze until page refresh) */
	let dismissed = $state<Set<string>>(new Set());

	const inboxItems = $derived.by<InboxItem[]>(() =>
		extractInboxItems(appState.people ?? [], appState.social ?? {}).filter(
			(item) => !dismissed.has(item.personId)
		)
	);

	/** Unreplied text inbox count — reacts to textInbox changes. */
	const unrepliedTextCount = $derived.by(() => {
		const texts = ((appState as any).textInbox as { replied?: boolean }[]) ?? [];
		return texts.filter((t) => !t.replied).length;
	});

	const overdueTextPeople = $derived.by<
		{ personId: string; name: string; oldestDays: number }[]
	>(() => {
		const texts =
			((appState as any).textInbox as {
				replied?: boolean;
				personId?: string;
				personName?: string;
				from?: string;
				receivedAt?: string;
			}[]) ?? [];
		const now = Date.now();
		const byPerson = new Map<string, { personId: string; name: string; oldestDays: number }>();
		for (const t of texts) {
			if (t.replied) continue;
			const pid = (t.personId ?? '').trim();
			if (!pid) continue;
			const ms = t.receivedAt ? Date.parse(t.receivedAt) : NaN;
			if (Number.isNaN(ms)) continue;
			const ageDays = Math.max(0, Math.floor((now - ms) / 86400000));
			if (ageDays < 1) continue;
			const p = (appState.people ?? []).find((x) => x.id === pid);
			const name = (p?.name ?? t.personName ?? t.from ?? 'Unknown').trim();
			const prev = byPerson.get(pid);
			if (!prev || ageDays > prev.oldestDays) {
				byPerson.set(pid, { personId: pid, name, oldestDays: ageDays });
			}
		}
		return [...byPerson.values()].sort((a, b) => b.oldestDays - a.oldestDays).slice(0, 5);
	});

	/** qh0r: surface WHO the unreplied texts are from so the home tab gives
	 *  the user an actionable "text these people back" preview instead of the
	 *  opaque count-only banner. Names are de-duplicated and capped to 3 so
	 *  the banner stays a single line; remainder collapses into "+N more".
	 *
	 *  02zo: also surface HOW OLD the oldest unreplied text is, so the
	 *  banner conveys urgency (today vs. 3d vs. a week+). The receivedAt
	 *  timestamp is optional, so we ignore entries without one when
	 *  computing age and fall back to a count-only urgency tier. */
	const unrepliedTextDigest = $derived.by<{
		names: string[];
		extra: number;
		oldestDays: number | null;
		urgency: 'fresh' | 'stale' | 'overdue';
	}>(() => {
		const texts =
			((appState as any).textInbox as { replied?: boolean; personId?: string; personName?: string; from?: string; receivedAt?: string }[]) ?? [];
		const seen = new Set<string>();
		const names: string[] = [];
		let oldestMs: number | null = null;
		const now = Date.now();
		for (const t of texts) {
			if (t.replied) continue;
			if (t.receivedAt) {
				const ms = Date.parse(t.receivedAt);
				if (!Number.isNaN(ms) && (oldestMs === null || ms < oldestMs)) oldestMs = ms;
			}
			let name = '';
			if (t.personId) {
				const p = (appState.people ?? []).find((x) => x.id === t.personId);
				name = p?.name ?? '';
			}
			if (!name) name = t.personName ?? t.from ?? '';
			name = name.trim();
			if (!name || seen.has(name)) continue;
			seen.add(name);
			names.push(name);
		}
		const cap = 3;
		const oldestDays = oldestMs === null ? null : Math.max(0, Math.floor((now - oldestMs) / 86400000));
		// Tiers: ≥3d = overdue (red), ≥1d = stale (amber), else fresh (blue).
		// If we have no timestamps, fall back to count-based urgency so the
		// banner still grades the pile (5+ unreplied = stale).
		let urgency: 'fresh' | 'stale' | 'overdue';
		if (oldestDays !== null) {
			urgency = oldestDays >= 3 ? 'overdue' : oldestDays >= 1 ? 'stale' : 'fresh';
		} else {
			urgency = unrepliedTextCount >= 5 ? 'stale' : 'fresh';
		}
		return {
			names: names.slice(0, cap),
			extra: Math.max(0, names.length - cap),
			oldestDays,
			urgency
		};
	});

	function urgencyLabel(d: number | null): string {
		if (d === null) return '';
		if (d === 0) return 'today';
		if (d === 1) return '1 day';
		if (d < 7) return `${d} days`;
		if (d < 14) return '1 week+';
		return `${Math.floor(d / 7)} weeks+`;
	}

	const visibleItems = $derived(showAll ? inboxItems : inboxItems.slice(0, PREVIEW_LIMIT));
	const hiddenCount = $derived(inboxItems.length - PREVIEW_LIMIT);

	const peopleArr = $derived.by(() => (appState.people ?? []) as Person[]);
	const selectedQuickPeople = $derived.by(() =>
		quickPersonIds
			.map((personId) => peopleArr.find((person) => person.id === personId))
			.filter((person): person is Person => Boolean(person))
	);
	const personSuggestions = $derived.by(() => {
		if (!quickPerson.trim()) return [];
		const q = quickPerson.toLowerCase();
		return peopleArr
			.filter(
				(person) => !quickPersonIds.includes(person.id) && person.name?.toLowerCase().includes(q)
			)
			.slice(0, 5);
	});
	const canSubmitQuickAdd = $derived.by(
		() => quickPersonIds.length > 0 || quickPerson.trim().length > 0
	);

	function labelForDays(days: number | null): string {
		if (days === null) return '';
		if (days === 0) return 'today';
		if (days === 1) return 'yesterday';
		return `${days}d ago`;
	}

	function iconForType(type: InboxItem['lastInteractionType']): string {
		if (type === 'texted') return '💬';
		if (type === 'called') return '📞';
		return '👋';
	}

	function initials(name: string): string {
		const rawBits = String(name || '')
			.trim()
			.split(/\s+/)
			.filter(Boolean);
		if (!rawBits.length) return '?';
		const bits = rawBits.filter((w) => w.replace(/[^A-Za-z]/g, '').length > 1);
		if (bits.length >= 2)
			return `${bits[0].slice(0, 1)}${bits[bits.length - 1].slice(0, 1)}`.toUpperCase();
		if (bits.length === 1 && rawBits.length >= 2)
			return `${rawBits[0].slice(0, 1)}${rawBits[rawBits.length - 1].slice(0, 1)}`.toUpperCase();
		if (bits.length === 1) return bits[0].slice(0, 1).toUpperCase();
		return rawBits[0].slice(0, 1).toUpperCase();
	}

	function firstName(name: string | undefined | null): string {
		const raw = String(name || '').trim();
		if (!raw) return '?';
		return raw.split(/\s+/)[0];
	}

	function personColor(person: Person): string {
		const relCat = (person as any).relCat || (person as any).relation || '';
		const v = String(relCat).toLowerCase();
		if (v.includes('partner')) return '#7F77DD';
		if (v.includes('close')) return '#BA7517';
		if (v.includes('family')) return '#378ADD';
		if (v.includes('friend')) return '#D4537E';
		if (v.includes('cowork') || v.includes('work')) return '#639922';
		if (v.includes('acquain')) return '#D85A30';
		if (v.includes('mentor')) return '#1D9E75';
		return (person as any).color || '#8e8b84';
	}

	function submitQuickAdd(): void {
		if (!canSubmitQuickAdd) return;
		// Build receivedAt from optional date/time inputs
		// Only auto-fill if user explicitly provides a date or time
		let receivedAt: string | undefined;
		if (quickDate) {
			const timePart = quickTime || '12:00';
			receivedAt = new Date(`${quickDate}T${timePart}`).toISOString();
		} else if (quickTime) {
			// Time without date: use today's date with provided time
			const today = new Date().toISOString().slice(0, 10);
			receivedAt = new Date(`${today}T${quickTime}`).toISOString();
		}
		// If neither date nor time provided, leave receivedAt undefined (user didn't explicitly log a time)

		const idBase = 'tx' + Date.now().toString(36);
		const note = quickNote.trim() || undefined;
		const manualPersonName = quickPerson.trim();
		const exactMatch = manualPersonName
			? peopleArr.find(
					(person) =>
						!quickPersonIds.includes(person.id) &&
						person.name?.toLowerCase() === manualPersonName.toLowerCase()
				)
			: undefined;
		const entries: TextEntry[] = selectedQuickPeople.length
			? selectedQuickPeople.map((person, index) => ({
					id: `${idBase}-${index}`,
					personId: person.id,
					receivedAt,
					note,
					replied: false
				}))
			: [
					{
						id: `${idBase}-0`,
						personId: exactMatch?.id ?? '',
						personName: exactMatch ? undefined : manualPersonName,
						receivedAt,
						note,
						replied: false
					}
				];

		if (!(appState as any).textInbox) (appState as any).textInbox = [];
		(appState as any).textInbox = [...((appState as any).textInbox as TextEntry[]), ...entries];
		clearQuickAdd();
	}

	function clearQuickAdd(): void {
		quickPerson = '';
		quickPersonIds = [];
		quickNote = '';
		quickDate = '';
		quickTime = '';
		quickAddOpen = false;
	}

	function selectSuggestion(p: Person): void {
		if (quickPersonIds.includes(p.id)) return;
		quickPersonIds = [...quickPersonIds, p.id];
		quickPerson = '';
	}

	function removeSuggestion(personId: string): void {
		quickPersonIds = quickPersonIds.filter((id) => id !== personId);
	}

	function dismissItem(personId: string): void {
		dismissed = new Set([...dismissed, personId]);
	}

	function dismissAll(): void {
		dismissed = new Set([...dismissed, ...inboxItems.map((i) => i.personId)]);
	}
</script>

<section class="su-inbox-root" aria-label="People inbox">
	<div class="su-inbox-toolbar">
		{#if inboxItems.length > 1}
			<button
				type="button"
				class="su-inbox-toolbar-btn"
				onclick={dismissAll}
				title="Dismiss all"
			>
				Clear all
			</button>
		{/if}
		<a href="/social?subtab=inbox" class="su-inbox-toolbar-link">View all →</a>
	</div>

	{#if inboxItems.length === 0 && unrepliedTextCount === 0}
		<p class="su-inbox-empty">All caught up — nothing waiting in inbox.</p>
	{:else}
		{#if unrepliedTextCount > 0}
			<!-- 02zo: banner now grades urgency — fresh (blue), stale
			     (amber, 1–2d), overdue (red, 3d+) — and shows how old
			     the oldest unreplied text is. The previous banner only
			     said "Text back X" with no sense of how late we were. -->
			<a
				href="/social?subtab=inbox"
				class="su-inbox-text-banner su-inbox-text-banner--{unrepliedTextDigest.urgency}"
			>
				<span class="su-inbox-text-banner-icon" aria-hidden="true">
					{unrepliedTextDigest.urgency === 'overdue' ? '⚠' : '💬'}
				</span>
				<span class="su-inbox-text-banner-body">
					<span class="su-inbox-text-banner-action">
						{unrepliedTextDigest.urgency === 'overdue'
							? 'Overdue · text back'
							: unrepliedTextDigest.urgency === 'stale'
								? 'Text back'
								: 'Reply'}
					</span>
					{#if unrepliedTextDigest.names.length > 0}
						<strong class="su-inbox-text-banner-names">
							{unrepliedTextDigest.names.join(', ')}{unrepliedTextDigest.extra > 0
								? ` +${unrepliedTextDigest.extra}`
								: ''}
						</strong>
					{:else}
						<strong>{unrepliedTextCount} unreplied text{unrepliedTextCount !== 1 ? 's' : ''}</strong>
					{/if}
				</span>
				<span class="su-inbox-text-banner-meta">
					{#if unrepliedTextDigest.oldestDays !== null}
						oldest · {urgencyLabel(unrepliedTextDigest.oldestDays)}
					{:else}
						{unrepliedTextCount}
					{/if}
				</span>
			</a>
			{#if overdueTextPeople.length > 0}
				<!-- hw70: banner gives urgency tier, but this list answers
				     "who exactly is overdue in text inbox?" with person-level
				     rows and age badges. -->
				<ul class="su-inbox-overdue-text-list" aria-label="Overdue text replies">
					{#each overdueTextPeople as row (row.personId)}
						<li>
							<a
								href={`/social?subtab=inbox&compose=${encodeURIComponent(row.personId)}`}
								class="su-inbox-overdue-text-item"
							>
								<span class="su-inbox-overdue-text-name">{row.name}</span>
								<span class="su-inbox-overdue-text-age">{row.oldestDays}d overdue</span>
							</a>
						</li>
					{/each}
				</ul>
			{/if}
		{/if}
		{#if inboxItems.length > 0}
			<ul class="su-inbox-list">
				{#each visibleItems as item (item.personId)}
					<li class="su-inbox-li">
						<!-- h8nn: primary row click now jumps straight to the Social
						     Log composer prefilled with this person, instead of
						     silently dismissing them. The Inbox is for taking
						     action ("text them back"), not for clearing visual
						     clutter. The dismiss control survives as a small ✕ on
						     the right for cases where the prompt isn't relevant. -->
						<a
							class="su-inbox-row su-inbox-row--{item.status}"
							href={`/social?subtab=log&compose=${encodeURIComponent(item.personId)}`}
							aria-label="Reach out to {item.personName} — last {item.lastInteractionType} {labelForDays(item.daysSince)}"
						>
							<span class="su-inbox-icon">{iconForType(item.lastInteractionType)}</span>
							<div class="su-inbox-body">
								<span class="su-inbox-name">{item.personName}</span>
								{#if item.lastInteractionDate}
									<span class="su-inbox-meta">
										last {item.lastInteractionType} · {labelForDays(item.daysSince)}
									</span>
								{/if}
							</div>
							<span class="su-inbox-cta">
								<!-- h8nn: action-oriented CTA so the row reads as "do
								     this" rather than just classifying the relationship. -->
								<span class="su-inbox-cta-icon" aria-hidden="true">📱</span>
								<span class="su-inbox-cta-label">{item.status === 'overdue' ? 'Reach out' : 'Say hi'}</span>
							</span>
						</a>
						<button
							type="button"
							class="su-inbox-dismiss"
							onclick={() => dismissItem(item.personId)}
							aria-label="Dismiss {item.personName} from inbox"
							title="Not now — clear from inbox">✕</button
						>
					</li>
				{/each}
			</ul>

			{#if inboxItems.length > PREVIEW_LIMIT}
				<button type="button" class="su-show-more" onclick={() => (showAll = !showAll)}>
					{showAll ? 'Show fewer' : `${hiddenCount} more`}
				</button>
			{/if}
		{/if}
	{/if}

	<!-- Quick add text message (6yvg) -->
	<div class="su-inbox-quickadd">
		{#if quickAddOpen}
			<form
				class="su-inbox-quickadd-form"
				onsubmit={(e) => {
					e.preventDefault();
					submitQuickAdd();
				}}
			>
				<div class="su-inbox-quickadd-row">
					<input
						type="text"
						class="su-inbox-quickadd-input"
						placeholder="Who texted you?"
						bind:value={quickPerson}
						autocomplete="off"
					/>
					<input
						type="text"
						class="su-inbox-quickadd-input su-inbox-quickadd-note"
						placeholder="Note (optional)"
						bind:value={quickNote}
					/>
				</div>
				{#if selectedQuickPeople.length > 0}
					<div class="su-inbox-quickadd-picked" aria-label="Selected people">
						{#each selectedQuickPeople as person (person.id)}
							<button
								type="button"
								class="su-inbox-quickadd-chip"
								onclick={() => removeSuggestion(person.id)}
							>
								<span class="su-inbox-chip-avatar" style="background:{personColor(person)}"
									>{initials(person.name)}</span
								>
								<span>{firstName(person.name)}</span>
								<span aria-hidden="true">✕</span>
							</button>
						{/each}
					</div>
				{/if}
				<div class="su-inbox-quickadd-row su-inbox-quickadd-datetime">
					<input
						type="date"
						class="su-inbox-quickadd-input su-inbox-quickadd-date"
						bind:value={quickDate}
					/>
					<input
						type="time"
						class="su-inbox-quickadd-input su-inbox-quickadd-time"
						bind:value={quickTime}
					/>
					<button type="submit" class="su-inbox-quickadd-btn" disabled={!canSubmitQuickAdd}
						>Add</button
					>
					<button type="button" class="su-inbox-quickadd-cancel" onclick={clearQuickAdd}>✕</button>
				</div>
				{#if personSuggestions.length > 0}
					<ul class="su-inbox-quickadd-suggestions">
						{#each personSuggestions as p (p.id)}
							<li>
								<button
									type="button"
									class="su-inbox-quickadd-sug"
									onclick={() => selectSuggestion(p)}>{p.name}</button
								>
							</li>
						{/each}
					</ul>
				{/if}
			</form>
		{:else}
			<button type="button" class="su-inbox-quickadd-toggle" onclick={() => (quickAddOpen = true)}>
				+ Log incoming text
			</button>
		{/if}
	</div>
</section>

<style>
	.su-inbox-root {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		margin-top: calc(-1 * var(--space-1));
	}

	.su-inbox-toolbar {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: var(--space-2);
		min-height: var(--space-4);
	}

	.su-inbox-toolbar-btn,
	.su-inbox-toolbar-link {
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--tx3);
		text-decoration: none;
		background: color-mix(in srgb, var(--bg3) 55%, transparent);
		border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
		border-radius: var(--radius-sm);
		padding: var(--space-1) var(--space-2);
		transition: border-color 0.12s ease, color 0.12s ease, background 0.12s ease;
	}

	.su-inbox-toolbar-btn {
		cursor: pointer;
		font-family: inherit;
	}

	.su-inbox-toolbar-btn:hover,
	.su-inbox-toolbar-link:hover {
		color: var(--tx);
		border-color: color-mix(in srgb, var(--g400) 35%, var(--bd));
		background: color-mix(in srgb, var(--bg3) 70%, transparent);
	}

	.su-inbox-empty {
		color: var(--tx3);
		font-size: var(--text-sm);
		font-style: normal;
		line-height: 1.45;
		margin: 0;
		padding: var(--space-3) var(--space-3-5);
		background: color-mix(in srgb, var(--bg3) 55%, transparent);
		border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
		border-radius: var(--radius-sm);
	}

	.su-inbox-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.su-inbox-list li {
		display: contents;
	}

	.su-inbox-row {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		width: 100%;
		padding: var(--space-2) var(--space-2-5);
		border: 0.5px solid transparent;
		border-radius: var(--radius-sm);
		background: color-mix(in srgb, var(--bg3) 55%, transparent);
		cursor: pointer;
		text-align: left;
		text-decoration: none;
		color: inherit;
		transition: background 0.12s ease, border-color 0.12s ease;
	}

	.su-inbox-row:hover,
	.su-inbox-row:focus-visible {
		background: color-mix(in srgb, var(--bg3) 70%, transparent);
		border-color: color-mix(in srgb, var(--bd) 80%, transparent);
	}

	.su-inbox-row:focus-visible {
		outline: 2px solid var(--color-focus-ring, #2980b9);
		outline-offset: 2px;
	}

	.su-inbox-icon {
		font-size: 1rem;
		flex-shrink: 0;
	}

	.su-inbox-body {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.su-inbox-name {
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--tx);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.su-inbox-meta {
		font-size: var(--text-xs);
		color: var(--tx2);
	}

	.su-inbox-badge {
		flex-shrink: 0;
		font-size: var(--text-xs);
		font-weight: 600;
		padding: var(--space-0-5) var(--space-1-5);
		border-radius: var(--radius-pill);
		text-transform: uppercase;
		letter-spacing: 0.03em;
	}

	.su-inbox-badge--overdue {
		background: color-mix(in srgb, var(--r500, #ef4444) 18%, transparent);
		color: var(--r700, #991b1b);
	}

	.su-inbox-badge--pending {
		background: color-mix(in srgb, #f59e0b 18%, transparent);
		color: #92400e;
	}

	/* h8nn: replace the static "pending / overdue" pill with an
	   action-oriented CTA. The row's whole right edge now reads as
	   "Reach out / Say hi" so the user sees a button, not a label. */
	.su-inbox-cta {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		flex-shrink: 0;
		padding: var(--space-1) var(--space-2);
		border-radius: var(--radius-pill);
		background: color-mix(in srgb, var(--g400, #16a34a) 12%, var(--bg, #fff));
		color: var(--g600, #16803c);
		font-size: var(--text-xs);
		font-weight: 600;
		white-space: nowrap;
	}
	.su-inbox-row--overdue .su-inbox-cta {
		background: color-mix(in srgb, var(--r500, #ef4444) 12%, var(--bg, #fff));
		color: var(--r600, #b91c1c);
	}
	.su-inbox-row:hover .su-inbox-cta {
		background: color-mix(in srgb, var(--g400, #16a34a) 22%, var(--bg, #fff));
	}
	.su-inbox-row--overdue:hover .su-inbox-cta {
		background: color-mix(in srgb, var(--r500, #ef4444) 22%, var(--bg, #fff));
	}
	.su-inbox-cta-icon {
		font-size: var(--text-sm);
		line-height: 1;
	}

	.su-inbox-caught-up {
		color: var(--tx2);
		font-style: italic;
		margin: var(--space-2) 0;
	}

	/* 02zo: banner is now a row with an icon, action+names, and an
	   urgency meta on the right. Urgency variants tint the banner so
	   it conveys "how late am I" at a glance: fresh = blue (default),
	   stale = amber (1–2d old), overdue = red (3d+). */
	.su-inbox-text-banner {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding: var(--space-2) var(--space-2-5);
		margin-bottom: 0;
		border: 0.5px solid color-mix(in srgb, var(--b400, #2563eb) 25%, var(--bd));
		border-radius: var(--radius-sm);
		background: color-mix(in srgb, var(--b400, #2563eb) 8%, var(--bg3));
		font-size: var(--text-sm);
		font-weight: 500;
		color: var(--b600, #1d4ed8);
		text-decoration: none;
		transition: background 0.1s;
	}
	.su-inbox-text-banner:hover {
		background: color-mix(in srgb, var(--b400, #2563eb) 14%, var(--bg, #fff));
	}
	.su-inbox-text-banner-icon {
		flex-shrink: 0;
		font-size: var(--text-base);
		line-height: 1;
	}
	.su-inbox-text-banner-body {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
		align-items: baseline;
	}
	.su-inbox-text-banner-action {
		font-weight: 600;
	}
	.su-inbox-text-banner-names {
		font-weight: 600;
		color: var(--b700, #1e3a8a);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		min-width: 0;
	}
	.su-inbox-text-banner-meta {
		flex-shrink: 0;
		font-size: var(--text-xs);
		font-weight: 600;
		padding: var(--space-0-5) var(--space-1-5);
		border-radius: var(--radius-pill);
		background: color-mix(in srgb, var(--b400, #2563eb) 14%, var(--bg, #fff));
		color: var(--b700, #1e3a8a);
	}
	.su-inbox-text-banner--stale {
		background: color-mix(in srgb, #f59e0b 12%, var(--bg, #fff));
		color: #92400e;
	}
	.su-inbox-text-banner--stale:hover {
		background: color-mix(in srgb, #f59e0b 20%, var(--bg, #fff));
	}
	.su-inbox-text-banner--stale .su-inbox-text-banner-names {
		color: #78350f;
	}
	.su-inbox-text-banner--stale .su-inbox-text-banner-meta {
		background: color-mix(in srgb, #f59e0b 22%, var(--bg, #fff));
		color: #78350f;
	}
	.su-inbox-text-banner--overdue {
		background: color-mix(in srgb, var(--r500, #ef4444) 12%, var(--bg, #fff));
		color: var(--r600, #b91c1c);
	}
	.su-inbox-text-banner--overdue:hover {
		background: color-mix(in srgb, var(--r500, #ef4444) 20%, var(--bg, #fff));
	}
	.su-inbox-text-banner--overdue .su-inbox-text-banner-names {
		color: var(--r700, #991b1b);
	}
	.su-inbox-text-banner--overdue .su-inbox-text-banner-meta {
		background: color-mix(in srgb, var(--r500, #ef4444) 22%, var(--bg, #fff));
		color: var(--r700, #991b1b);
	}
	.su-inbox-overdue-text-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}
	.su-inbox-overdue-text-item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		padding: var(--space-2) var(--space-2-5);
		border: 0.5px solid color-mix(in srgb, var(--r500, #ef4444) 25%, var(--bd));
		border-radius: var(--radius-sm);
		background: color-mix(in srgb, var(--r500, #ef4444) 8%, var(--bg3));
		color: inherit;
		text-decoration: none;
	}
	.su-inbox-overdue-text-item:hover {
		background: color-mix(in srgb, var(--r500, #ef4444) 14%, var(--bg, #fff));
	}
	.su-inbox-overdue-text-name {
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--tx);
	}
	.su-inbox-overdue-text-age {
		flex-shrink: 0;
		font-size: var(--text-2xs);
		font-weight: 600;
		color: var(--r700, #991b1b);
		padding: var(--space-0-5) var(--space-1);
		border-radius: var(--radius-pill);
		background: color-mix(in srgb, var(--r500, #ef4444) 18%, var(--bg, #fff));
	}

	/* Quick-add form (6yvg) */
	.su-inbox-quickadd {
		padding: 0;
		margin-top: var(--space-1);
	}
	.su-inbox-quickadd-toggle {
		background: color-mix(in srgb, var(--bg3) 55%, transparent);
		border: 0.5px dashed color-mix(in srgb, var(--bd) 80%, transparent);
		border-radius: var(--radius-sm);
		padding: var(--space-2) var(--space-2-5);
		font-size: var(--text-sm);
		color: var(--tx2);
		cursor: pointer;
		width: 100%;
		text-align: center;
		font-family: inherit;
		transition:
			border-color 0.12s ease,
			color 0.12s ease,
			background 0.12s ease;
	}
	.su-inbox-quickadd-toggle:hover {
		border-color: color-mix(in srgb, var(--g400) 35%, var(--bd));
		color: var(--tx);
		background: color-mix(in srgb, var(--bg3) 70%, transparent);
	}
	.su-inbox-quickadd-form {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}
	.su-inbox-quickadd-row {
		display: flex;
		gap: var(--space-1);
		align-items: center;
	}
	.su-inbox-quickadd-picked {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
	}
	.su-inbox-quickadd-input {
		flex: 1;
		min-width: 0;
		padding: var(--space-1-5) var(--space-2);
		border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
		border-radius: var(--radius-sm);
		font-size: var(--text-sm);
		font-family: inherit;
		background: color-mix(in srgb, var(--bg) 94%, transparent);
		color: var(--tx);
	}
	.su-inbox-quickadd-input:focus {
		outline: none;
		border-color: color-mix(in srgb, var(--g400) 45%, var(--bd));
	}
	.su-inbox-quickadd-note {
		flex: 1.5;
	}
	.su-inbox-quickadd-datetime {
		font-size: var(--text-xs);
	}
	.su-inbox-quickadd-date,
	.su-inbox-quickadd-time {
		flex: 0 1 auto;
		max-width: 140px;
		font-size: var(--text-xs);
	}
	.su-inbox-quickadd-btn {
		padding: var(--space-1-5) var(--space-2-5);
		border: 0.5px solid color-mix(in srgb, var(--g400) 45%, var(--bd));
		border-radius: var(--radius-sm);
		background: color-mix(in srgb, var(--g400) 14%, var(--bg3));
		color: var(--tx);
		font-size: var(--text-sm);
		font-weight: 600;
		cursor: pointer;
		font-family: inherit;
		white-space: nowrap;
	}
	.su-inbox-quickadd-btn:disabled {
		opacity: 0.4;
		cursor: default;
	}
	.su-inbox-quickadd-cancel {
		background: color-mix(in srgb, var(--bg3) 55%, transparent);
		border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
		border-radius: var(--radius-sm);
		font-size: var(--text-sm);
		cursor: pointer;
		color: var(--tx3);
		padding: var(--space-1) var(--space-2);
		font-family: inherit;
	}
	.su-inbox-quickadd-chip {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		padding: var(--space-1) var(--space-2);
		border: 1px solid color-mix(in srgb, var(--b400, #2563eb) 28%, var(--border, #d1d5db));
		border-radius: var(--radius-pill);
		background: color-mix(in srgb, var(--b400, #2563eb) 10%, var(--bg, #fff));
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--b700, #1d4ed8);
		cursor: pointer;
		font-family: inherit;
	}
	.su-inbox-quickadd-chip:hover {
		background: color-mix(in srgb, var(--b400, #2563eb) 16%, var(--bg, #fff));
	}
	.su-inbox-quickadd-suggestions {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
	}
	.su-inbox-quickadd-sug {
		padding: var(--space-1) var(--space-2);
		border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
		border-radius: var(--radius-sm);
		background: color-mix(in srgb, var(--bg3) 55%, transparent);
		font-size: var(--text-xs);
		cursor: pointer;
		color: var(--tx);
		font-family: inherit;
		transition: background 0.12s ease, border-color 0.12s ease;
	}
	.su-inbox-quickadd-sug:hover {
		background: color-mix(in srgb, var(--bg3) 70%, transparent);
		border-color: color-mix(in srgb, var(--g400) 35%, var(--bd));
	}

	/* Dismiss button (w32x/cq7b) */
	.su-inbox-li {
		display: flex;
		align-items: center;
	}
	.su-inbox-li .su-inbox-row {
		flex: 1;
		min-width: 0;
	}
	.su-inbox-dismiss {
		flex-shrink: 0;
		width: 24px;
		height: 24px;
		display: flex;
		align-items: center;
		justify-content: center;
		background: color-mix(in srgb, var(--bg3) 55%, transparent);
		border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
		border-radius: var(--radius-sm);
		color: var(--tx3);
		font-size: var(--text-xs);
		cursor: pointer;
		opacity: 0;
		transition:
			opacity 0.15s,
			background 0.12s ease,
			border-color 0.12s ease;
	}
	.su-inbox-li:hover .su-inbox-dismiss,
	.su-inbox-li:focus-within .su-inbox-dismiss {
		opacity: 1;
	}
	.su-inbox-dismiss:hover {
		background: color-mix(in srgb, var(--bg3) 70%, transparent);
		border-color: color-mix(in srgb, var(--g400) 35%, var(--bd));
		color: var(--tx);
	}
	.su-inbox-chip-avatar {
		width: 18px;
		height: 18px;
		border-radius: var(--radius-pill);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-size: var(--text-xs);
		font-weight: 700;
		line-height: 1;
		color: #fff;
		flex-shrink: 0;
	}
</style>
