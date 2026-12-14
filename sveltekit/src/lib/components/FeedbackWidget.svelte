<script lang="ts">
import { onMount } from 'svelte';
import { afterNavigate } from '$app/navigation';

const API = 'http://localhost:4000/api/feedback';

type IssueType = 'bug' | 'feature' | 'improvement' | null;
type IssuePriority = 'critical' | 'high' | 'medium' | 'low' | null;
type IssueStatus = 'open' | 'triaged' | 'in-progress' | 'fix-requested' | 'fixed' | 'resolved' | 'wont-fix';
type StatusView = 'open' | 'resolved' | 'wont-fix' | 'all';
type SortMode = 'newest' | 'oldest' | 'priority';
type IssueImpact = 'blocker' | 'friction' | 'minor' | null;
type IssueFrequency = 'always' | 'sometimes' | 'once' | null;

interface Issue {
id: string;
tab: string;
subtab: string;
description: string;
createdAt: string;
resolved: boolean;
type: IssueType;
priority: IssuePriority;
status: IssueStatus;
verifiedResolved?: boolean;
	verifiedResolvedAt?: string;
	resolvedNote?: string;
	fixedNote?: string;
	triagedAt?: string;
	editedAt?: string;
	impact?: IssueImpact;
	frequency?: IssueFrequency;
	reproHint?: string;
	viewport?: string;
	pageUrl?: string;
	fixedAt?: string;
	relatedIds?: string[];  // linked/related issue IDs (ah7c)
	notes?: string;         // general notes/memory (frwc)
}

const TYPE_META = {
bug:         { emoji: '🐛', label: 'Bug',     color: '#e05555' },
feature:     { emoji: '✨', label: 'Feature', color: '#7f77dd' },
improvement: { emoji: '🎨', label: 'UX',      color: '#2a9d8f' },
} as const;

const PRIORITY_META = {
critical: { label: 'Critical', color: '#e05555' },
high:     { label: 'High',     color: '#dd7733' },
medium:   { label: 'Medium',   color: '#c8a020' },
low:      { label: 'Low',      color: '#6080a0' },
} as const;

const IMPACT_META = {
	blocker: 'Blocker',
	friction: 'Friction',
	minor: 'Minor',
} as const;

const FREQUENCY_META = {
	always: 'Always',
	sometimes: 'Sometimes',
	once: 'Once',
} as const;

let open = $state(false);
let mounted = $state(false);
// Hides the whole widget once the backend proves unreachable (e.g. the
// public demo export, which has no news-server.js running) — no error
// UI shown to a visitor, it just never appears.
let backendUnreachable = $state(false);
let items = $state<Issue[]>([]);
let lines = $state(['']);
let submitting = $state(false);
let submitMsg = $state('');
let filterType = $state<IssueType | 'all'>('all');
let filterLocation = $state<string>('all');
let statusView = $state<StatusView>('open');
let searchQuery = $state('');
let sortMode = $state<SortMode>('newest');
let filtersCollapsed = $state(true);
// Edit state: maps item id → draft description string (null = not editing)
let editingId = $state<string | null>(null);
let editDraft = $state('');
let editTab = $state('');
let editSubtab = $state('');
let editSubtabMode = $state<'edit' | 'log' | 'notes'>('edit');
let editNotesDraft = $state('');
let editRelatedDraft = $state<string[]>([]);
let editRelatedSearch = $state('');

function ctx() {
	if (typeof window === 'undefined') return { tab: '', subtab: '' };
	const tab = window.location.pathname.replace(/^\//, '') || 'home';
	const hash = window.location.hash.replace('#', '');
	// 9pkq: the widget previously only read `?sub=` from the query string, but
	// the app uses `?subtab=` everywhere (and Habits uses `?view=`). That
	// caused every newly logged issue to land with an empty subtab. Try the
	// real param names in priority order, then fall back to the URL hash.
	const params = new URLSearchParams(window.location.search);
	const sub =
		params.get('subtab') ??
		params.get('view') ??
		params.get('sub') ??
		hash ??
		'';
	return { tab, subtab: sub };
}

function addLine() { lines = [...lines, '']; }

function captureEnvironment() {
	if (typeof window === 'undefined') return { viewport: '', pageUrl: '' };
	return {
		viewport: `${window.innerWidth}×${window.innerHeight}`,
		pageUrl: `${window.location.pathname}${window.location.search}${window.location.hash}`,
	};
}

async function submit() {
const filled = lines.map((l) => l.trim()).filter(Boolean);
if (!filled.length) return;
	submitting = true;
	submitMsg = '';
	const { tab, subtab } = ctx();
	const { viewport, pageUrl } = captureEnvironment();
	const now = new Date().toISOString();
	// Type/priority intentionally left null — ritual-debugger triages these
	const payload: Issue[] = filled.map((desc) => ({
	id: `fb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
	tab,
subtab,
description: desc,
createdAt: now,
	resolved: false,
	type: null,
	priority: null,
	status: 'open',
	viewport: viewport || undefined,
	pageUrl: pageUrl || undefined,
	}));
try {
const res = await fetch(API, {
method: 'POST',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify(payload)
});
	if (res.ok) {
	submitMsg = `✓ ${filled.length} logged — Copilot will triage`;
	lines = [''];
	await loadFromServer();
} else {
submitMsg = '✗ Server error — is news-server running?';
}
} catch {
submitMsg = '✗ Cannot reach server (port 4000)';
}
submitting = false;
}

async function patchItem(id: string, patch: Partial<Issue>) {
items = items.map((i) => (i.id === id ? { ...i, ...patch } : i));
try {
await fetch(`${API}/${id}`, {
method: 'PATCH',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify(patch)
});
} catch { /* ignore */ }
}

function resolveItem(id: string) {
	return patchItem(id, { resolved: true, status: 'resolved', verifiedResolved: false, verifiedResolvedAt: '' });
}
function verifyResolvedItem(id: string) {
	return patchItem(id, { verifiedResolved: true, verifiedResolvedAt: new Date().toISOString() });
}
function unverifyResolvedItem(id: string) {
	return patchItem(id, { verifiedResolved: false, verifiedResolvedAt: '' });
}
function wontFixItem(id: string) {
	return patchItem(id, { resolved: true, status: 'wont-fix', verifiedResolved: false, verifiedResolvedAt: '' });
}
function reopenItem(id: string)  {
	return patchItem(id, { resolved: false, status: 'open', verifiedResolved: false, verifiedResolvedAt: '' });
}
async function reopenAndEdit(item: Issue) {
	await reopenItem(item.id);
	const reopened = items.find((i) => i.id === item.id) ?? { ...item, resolved: false, status: 'open' as IssueStatus };
	startEdit(reopened);
}

// Edit flow:
// - Untriaged (type=null): edit in place, no reset needed
// - Triaged/In-progress (type set): edit resets triage so agent re-classifies
function startEdit(item: Issue) {
editingId = item.id;
editDraft = item.description;
editTab = item.tab;
editSubtab = item.subtab;
editSubtabMode = 'edit';
editNotesDraft = item.notes ?? '';
editRelatedDraft = [...(item.relatedIds ?? [])];
editRelatedSearch = '';
}

function cancelEdit() {
editingId = null;
editDraft = '';
editTab = '';
editSubtab = '';
editSubtabMode = 'edit';
editNotesDraft = '';
editRelatedDraft = [];
editRelatedSearch = '';
}

async function saveEdit(item: Issue) {
const newDesc = editDraft.trim();
if (!newDesc) { cancelEdit(); return; }

const newNotes = editNotesDraft.trim() || undefined;
const newRelated = editRelatedDraft.length > 0 ? [...editRelatedDraft] : undefined;

const descChanged = newDesc !== item.description;
const notesChanged = newNotes !== (item.notes ?? undefined);
const relatedChanged = JSON.stringify(newRelated ?? []) !== JSON.stringify(item.relatedIds ?? []);

if (!descChanged && !notesChanged && !relatedChanged) { cancelEdit(); return; }

	const wasTriaged = !!item.type || item.status === 'triaged' || item.status === 'in-progress';
	const patch: Partial<Issue> = {
		description: newDesc,
		editedAt: new Date().toISOString(),
		notes: newNotes,
		relatedIds: newRelated,
	};
	if (item.resolved) {
		patch.verifiedResolved = false;
		patch.verifiedResolvedAt = '';
	}
	// Reset triage only if description changed — needs re-review
	if (wasTriaged && !item.resolved && descChanged) {
		patch.type = null;
		patch.priority = null;
		patch.status = 'open';
	}
	await patchItem(item.id, patch);
cancelEdit();
}

function isTriage(item: Issue) {
return !!item.type || item.status === 'triaged' || item.status === 'in-progress';
}

// Related issue helpers (ah7c)
function addRelatedId(relatedId: string) {
	if (!editRelatedDraft.includes(relatedId)) {
		editRelatedDraft = [...editRelatedDraft, relatedId];
	}
	editRelatedSearch = '';
}
function removeRelatedId(relatedId: string) {
	editRelatedDraft = editRelatedDraft.filter((id) => id !== relatedId);
}
function relatedSearchResults(): Issue[] {
	const q = editRelatedSearch.trim().toLowerCase();
	if (!q || !editingId) return [];
	return items
		.filter((i) =>
			i.id !== editingId &&
			!editRelatedDraft.includes(i.id) &&
			(i.id.toLowerCase().includes(q) || i.description.toLowerCase().includes(q))
		)
		.slice(0, 5);
}
function getRelatedItem(id: string): Issue | undefined {
	return items.find((i) => i.id === id);
}

/** Inline triage edit — called when type or priority selects change */
async function patchTypePriority(id: string, type: IssueType, priority: IssuePriority) {
	await patchItem(id, { type, priority, status: (type ? 'triaged' : 'open') as IssueStatus, triagedAt: new Date().toISOString() });
}
function isVerifiedResolved(item: Issue) {
	return (item.status === 'resolved' || item.status === 'fixed') && !!item.verifiedResolved;
}

function openItems() { return items.filter((i) => !i.resolved); }
function closedItems() { return items.filter((i) => i.resolved); }
function matchesStatusView(item: Issue) {
	if (statusView === 'all') return true;
	if (statusView === 'open') {
		// Only show items that haven't been worked on yet
		return item.status !== 'fixed' && item.status !== 'resolved' && item.status !== 'wont-fix' && !item.resolved;
	}
	if (statusView === 'wont-fix') return item.status === 'wont-fix';
	// Resolved view: show items that have been fixed/resolved but the user hasn't
	// confirmed them yet by clicking ☐ Done. Items the user verified are hidden
	// from this list — they live in "All" only. (nn8c / 89e5)
	if (statusView === 'resolved') {
		return (item.status === 'fixed' || item.status === 'resolved') && !isVerifiedResolved(item);
	}
	return false;
}
function matchesType(item: Issue) {
	return filterType === 'all' ? true : item.type === filterType;
}
function normalizeLocation(tab: string) {
	const raw = (tab || 'home').trim().toLowerCase();
	if (!raw) return 'home';
	return raw.split('/')[0];
}
function locationLabel(tab: string) {
	const normalized = normalizeLocation(tab);
	const aliases: Record<string, string> = {
		social: 'Social',
		people: 'Social',
		goals: 'Goals',
		mood: 'Mood',
		career: 'Career',
		journal: 'Journal',
		calendar: 'Calendar',
		home: 'Home',
	};
	if (aliases[normalized]) return aliases[normalized];
	return normalized
		.replace(/[-_]+/g, ' ')
		.replace(/\b\w/g, (ch) => ch.toUpperCase());
}
function locationOptions() {
	const order = ['social', 'people', 'goals', 'mood', 'career', 'journal', 'calendar', 'home'];
	const unique: Record<string, true> = {};
	for (const item of items) {
		const key = normalizeLocation(item.tab);
		unique[key] = true;
	}
	return Object.keys(unique)
		.sort((a, b) => {
			const aIdx = order.indexOf(a);
			const bIdx = order.indexOf(b);
			if (aIdx !== -1 || bIdx !== -1) {
				if (aIdx === -1) return 1;
				if (bIdx === -1) return -1;
				return aIdx - bIdx;
			}
			return locationLabel(a).localeCompare(locationLabel(b));
		})
		.map((value) => ({ value, label: locationLabel(value) }));
}
function tabOptions() {
	const order = ['social', 'people', 'goals', 'mood', 'career', 'journal', 'calendar', 'home'];
	const unique: Record<string, true> = {};
	for (const item of items) {
		const key = normalizeLocation(item.tab);
		unique[key] = true;
	}
	return Object.keys(unique)
		.sort((a, b) => {
			const aIdx = order.indexOf(a);
			const bIdx = order.indexOf(b);
			if (aIdx !== -1 || bIdx !== -1) {
				if (aIdx === -1) return 1;
				if (bIdx === -1) return -1;
				return aIdx - bIdx;
			}
			return locationLabel(a).localeCompare(locationLabel(b));
		})
		.map((value) => ({ value, label: locationLabel(value) }));
}
// Known subtabs per tab — surfaces meaningful options even when no past
// item has been logged with that subtab yet (mf72). Discovered subtabs
// from existing items get unioned in.
const KNOWN_SUBTABS: Record<string, string[]> = {
	social: ['log', 'inbox', 'calendar', 'people', 'analytics'],
	goals: ['active', 'completed', 'analytics', 'planner'],
	career: ['find', 'interested', 'tracker', 'inbox', 'dashboard'],
	habits: ['today', 'all', 'view', 'log'],
	journal: ['entries', 'letters'],
	mood: ['log', 'analytics'],
	insights: ['overview', 'correlations', 'trends'],
	summary: ['planner', 'inbox'],
	changelog: ['changelog', 'learnings', 'resolved'],
};
function subtabOptions() {
	const unique: Record<string, true> = {};
	const normalized = normalizeLocation(editTab);
	for (const item of items) {
		if (item.subtab && normalizeLocation(item.tab) === normalized) {
			unique[item.subtab] = true;
		}
	}
	for (const sub of KNOWN_SUBTABS[normalized] ?? []) unique[sub] = true;
	return Object.keys(unique)
		.sort()
		.map((value) => ({ value, label: value || '(none)' }));
}
function matchesLocation(item: Issue) {
	return filterLocation === 'all' ? true : normalizeLocation(item.tab) === filterLocation;
}
function matchesSearch(item: Issue) {
	const q = searchQuery.trim().toLowerCase();
	if (!q) return true;
	const haystack = `${item.description} ${item.tab} ${item.subtab} ${item.status} ${item.impact ?? ''} ${item.frequency ?? ''} ${item.reproHint ?? ''}`.toLowerCase();
	return haystack.includes(q);
}
function compareBySort(a: Issue, b: Issue) {
	const aTime = Date.parse(a.createdAt || '') || 0;
	const bTime = Date.parse(b.createdAt || '') || 0;
	if (sortMode === 'oldest') return aTime - bTime;
	if (sortMode === 'priority') {
		const rank: Record<Exclude<IssuePriority, null>, number> = { critical: 0, high: 1, medium: 2, low: 3 };
		const aRank = a.priority ? rank[a.priority] : 9;
		const bRank = b.priority ? rank[b.priority] : 9;
		if (aRank !== bRank) return aRank - bRank;
		if (a.resolved !== b.resolved) return Number(a.resolved) - Number(b.resolved);
		return bTime - aTime;
	}
	return bTime - aTime;
}
function filteredItems() {
	return items
		.filter(matchesStatusView)
		.filter(matchesLocation)
		.filter(matchesType)
		.filter(matchesSearch)
		.sort(compareBySort);
}
function trueOpenItems() {
	return items.filter((i) => i.status !== 'fixed' && i.status !== 'resolved' && i.status !== 'wont-fix' && !i.resolved);
}
function statsFor(type: IssueType) { return trueOpenItems().filter((i) => i.type === type).length; }
function untriagedCount() { return trueOpenItems().filter((i) => !i.type).length; }
function openCount() { 
	// True "open" issues are those that haven't been worked on yet
	// Exclude: status='fixed', 'resolved', 'wont-fix'
	return items.filter((i) => i.status !== 'fixed' && i.status !== 'resolved' && i.status !== 'wont-fix' && !i.resolved).length; 
}
function awaitingVerificationCount() {
	// Must mirror `matchesStatusView('resolved')` exactly (83zq) — the trigger
	// pill's ✓ count was filtering out fixed-and-also-resolved items, but the
	// in-panel "Resolved" filter shows all fixed-or-resolved items that the
	// user hasn't verified yet, so the two views disagreed (e.g. trigger said
	// 3 but the panel showed 15).
	return items.filter((i) => (i.status === 'fixed' || i.status === 'resolved') && !isVerifiedResolved(i)).length;
}
function statusViewCount(view: StatusView) {
	if (view === 'all') return items.length;
	if (view === 'open') return items.filter((i) => i.status !== 'fixed' && i.status !== 'resolved' && i.status !== 'wont-fix' && !i.resolved).length;
	if (view === 'wont-fix') return items.filter((i) => i.status === 'wont-fix').length;
	if (view === 'resolved') return items.filter((i) => (i.status === 'fixed' || i.status === 'resolved') && !isVerifiedResolved(i)).length;
	return 0;
}
function statusLabel() {
	if (statusView === 'all') return 'All issues';
	if (statusView === 'resolved') return 'Resolved issues';
	if (statusView === 'wont-fix') return "Won't fix issues";
	return 'Open issues';
}
function clearFilters() {
	statusView = 'open';
	filterLocation = 'all';
	filterType = 'all';
	searchQuery = '';
	sortMode = 'newest';
}
function activeFilterCount() {
	let count = 0;
	if (statusView !== 'open') count++;
	if (filterLocation !== 'all') count++;
	if (filterType !== 'all') count++;
	if (searchQuery.trim()) count++;
	if (sortMode !== 'newest') count++;
	return count;
}
function hasActiveFilters() {
	return activeFilterCount() > 0;
}

// Workqueue threshold logic lives on the server now (evaluateWorkqueueThresholds).
// Widget just marks status — server writes data/debugger-trigger.json automatically.

async function loadFromServer() {
  try {
    const res = await fetch(API);
    if (res.ok) { items = await res.json(); backendUnreachable = false; }
  } catch { items = []; backendUnreachable = true; }
}

// Per-item fix request (bug/UX) — marks status; server detects and writes trigger
async function requestFix(item: Issue) {
  await patchItem(item.id, { status: 'fix-requested' as IssueStatus });
}

// Per-item build request (feature) — marks status
async function requestBuild(item: Issue) {
  await patchItem(item.id, { status: 'fix-requested' as IssueStatus });
}

// General fix all — marks all triaged bugs/UX as fix-requested
async function launchDebugger() {
  const toFix = openItems().filter(i => (i.type === 'bug' || i.type === 'improvement') && i.status === 'triaged');
  for (const item of toFix) {
    await patchItem(item.id, { status: 'fix-requested' as IssueStatus });
  }
}

onMount(() => {
	mounted = true;
	loadFromServer();

	// nhbe: keep counts fresh even while the panel is open. The previous
	// "only refresh when closed" behavior let header stats drift from the
	// server-triaged state during long sessions.
	const interval = setInterval(() => {
		loadFromServer();
	}, 5000);

	// External "Report issue" buttons (e.g. on the changelog page) dispatch
	// 'ritual:feedback-open' on window to surface the panel without needing a
	// direct ref to the widget. Optional `detail.focusId` scrolls to a specific
	// item — used by Resume after the user clicks a "Fixed in" link.
	const handleOpen = (e: Event) => {
		const detail = (e as CustomEvent<{ focusId?: string } | undefined>).detail;
		open = true;
		loadFromServer();
		if (detail?.focusId) {
			pendingFocusId = detail.focusId;
		}
	};

	// Bridge for delegated `data-ritual-action="feedback-open"` clicks so that
	// any markup with that attribute opens the widget (no per-component wiring).
	const handleDelegatedClick = (e: MouseEvent) => {
		const target = e.target as HTMLElement | null;
		const trigger = target?.closest?.('[data-ritual-action="feedback-open"]');
		if (trigger) {
			e.preventDefault();
			open = true;
			loadFromServer();
		}
	};

	// Restore focus after a "Fixed in" link took the user to a different page.
	try {
		const raw = sessionStorage.getItem('ritual_feedback_pending_focus');
		if (raw) {
			const parsed = JSON.parse(raw) as { id?: string; ts?: number };
			if (parsed?.id && parsed.ts && Date.now() - parsed.ts < 5 * 60 * 1000) {
				open = true;
				pendingFocusId = parsed.id;
			}
			sessionStorage.removeItem('ritual_feedback_pending_focus');
		}
	} catch {
		/* no-op */
	}

	window.addEventListener('ritual:feedback-open', handleOpen);
	document.addEventListener('click', handleDelegatedClick, true);

	return () => {
		clearInterval(interval);
		window.removeEventListener('ritual:feedback-open', handleOpen);
		document.removeEventListener('click', handleDelegatedClick, true);
	};
});

let pendingFocusId = $state<string | null>(null);

// SPA navigations don't remount the layout, so onMount won't re-read
// sessionStorage. Re-check after every navigation to support clicks on the
// "Fixed in" link from the widget that uses client-side routing (jxgy).
afterNavigate(() => {
	try {
		const raw = sessionStorage.getItem('ritual_feedback_pending_focus');
		if (!raw) return;
		const parsed = JSON.parse(raw) as { id?: string; ts?: number };
		if (parsed?.id && parsed.ts && Date.now() - parsed.ts < 5 * 60 * 1000) {
			open = true;
			pendingFocusId = parsed.id;
			loadFromServer();
		}
		sessionStorage.removeItem('ritual_feedback_pending_focus');
	} catch {
		/* no-op */
	}
});

$effect(() => {
	if (!open || !pendingFocusId || items.length === 0) return;
	const id = pendingFocusId;
	pendingFocusId = null;
	queueMicrotask(() => {
		const el = document.querySelector(`[data-feedback-id="${id}"]`);
		if (el && el instanceof HTMLElement) {
			el.scrollIntoView({ behavior: 'smooth', block: 'center' });
			el.classList.add('fb-item--focused');
			setTimeout(() => el.classList.remove('fb-item--focused'), 1800);
		}
	});
});
</script>

{#if mounted && !backendUnreachable}
<button
class="fb-trigger"
onclick={() => { open = !open; if (open) loadFromServer(); }}
title="Log UI issues"
aria-label="Open feedback panel"
>
🐛{openCount() > 0 || awaitingVerificationCount() > 0 ? ` ${openCount()} 🔨 | ${awaitingVerificationCount()} ✓` : ''}
</button>

{#if open}
<div class="fb-panel" role="dialog" aria-label="Issue log">

<!-- Header with stats -->
<div class="fb-header">
<div class="fb-header-left">
<span class="fb-title">Issue Log</span>
{#if openCount() > 0}
<div class="fb-stats">
{#if statsFor('bug') > 0}<span class="fb-stat fb-stat-bug">🐛 {statsFor('bug')}</span>{/if}
{#if statsFor('feature') > 0}<span class="fb-stat fb-stat-feature">✨ {statsFor('feature')}</span>{/if}
{#if statsFor('improvement') > 0}<span class="fb-stat fb-stat-ux">🎨 {statsFor('improvement')}</span>{/if}
{#if untriagedCount() > 0}<span class="fb-stat fb-stat-null">? {untriagedCount()}</span>{/if}
</div>
{/if}
</div>
<div class="fb-header-right">
{#if openCount() > 0}
<button class="fb-header-action" onclick={launchDebugger} title="Fix all bugs & UX with ritual-debugger">🔧</button>
{/if}
<button class="fb-close" onclick={() => (open = false)} aria-label="Close">✕</button>
</div>
</div>

<!-- Context breadcrumb -->
<div class="fb-context">
📍 <strong>{ctx().tab}</strong>{ctx().subtab ? ` / ${ctx().subtab}` : ''}
</div>

<!-- Submit form — no type/priority; agent handles triage -->
<div class="fb-form">
<div class="fb-hint">Just describe it — Copilot will triage type &amp; priority.</div>
<div class="fb-lines">
{#each lines as _, i (i)}
<div class="fb-line-row">
<span class="fb-bullet">•</span>
<textarea
class="fb-line-input"
bind:value={lines[i]}
placeholder="Describe the issue or request…"
rows={1}
oninput={(e) => { const t = e.currentTarget; t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; }}
onkeydown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); addLine(); } }}
></textarea>
</div>
{/each}
</div>
<div class="fb-form-footer">
<button class="fb-add-btn" onclick={addLine}>+ line</button>
<div class="fb-submit-row">
{#if submitMsg}<span class="fb-msg">{submitMsg}</span>{/if}
<button class="fb-submit" onclick={submit} disabled={submitting}>
{submitting ? 'Sending…' : 'Send to Copilot'}
</button>
</div>
</div>
</div>

<div class="fb-filter-toggle-row">
<button
class="fb-filter-toggle-btn"
onclick={() => { filtersCollapsed = !filtersCollapsed; }}
aria-expanded={!filtersCollapsed}
title={filtersCollapsed ? 'Show filters' : 'Hide filters'}
>{filtersCollapsed ? 'Show filters' : 'Hide filters'}{hasActiveFilters() ? ` (${activeFilterCount()} active)` : ''}</button>
{#if hasActiveFilters()}
<button class="fb-clear-btn fb-clear-btn--compact" onclick={clearFilters} title="Clear all filters">Clear</button>
{/if}
</div>

{#if !filtersCollapsed}
<!-- List controls -->
<div class="fb-controls">
<div class="fb-controls-main">
<div class="fb-status-toggle" role="group" aria-label="Status view">
{#each [['open','Open'], ['resolved','Resolved'], ['wont-fix',"Won't fix"], ['all','All']] as [val, label] (val)}
<button
class="fb-status-btn {statusView === val ? 'fb-status-btn-active' : ''}"
onclick={() => { statusView = val as StatusView; }}
aria-pressed={statusView === val}
>{label} <span class="fb-status-btn-count">({statusViewCount(val as StatusView)})</span></button>
{/each}
</div>
<div class="fb-search-row">
<label class="fb-search-wrap">
<span class="fb-visually-hidden">Search issues</span>
<input
class="fb-search-input"
bind:value={searchQuery}
placeholder="Search issues…"
aria-label="Search issues"
/>
</label>
<button
class="fb-clear-btn"
onclick={clearFilters}
disabled={!hasActiveFilters()}
title="Clear all filters"
>Clear</button>
</div>
</div>
<div class="fb-controls-selects">
<label class="fb-sort-wrap">
<span class="fb-visually-hidden">Sort issues</span>
<span class="fb-control-label">Sort</span>
<select class="fb-sort-select" bind:value={sortMode} aria-label="Sort issues">
<option value="newest">Newest</option>
<option value="oldest">Oldest</option>
<option value="priority">Priority</option>
</select>
</label>
<label class="fb-sort-wrap">
<span class="fb-visually-hidden">Issue type filter</span>
<span class="fb-control-label">Type</span>
<select class="fb-sort-select" bind:value={filterType} aria-label="Filter by issue type">
<option value="all">All types</option>
<option value="bug">🐛 Bugs</option>
<option value="feature">✨ Features</option>
<option value="improvement">🎨 UX</option>
</select>
</label>
</div>
</div>

<div class="fb-filters-wrap">
<div class="fb-filters" role="group" aria-label="Filter by location">
{#each [{ value: 'all', label: 'All' }, ...locationOptions()] as location (location.value)}
<button
class="fb-filter-tab {filterLocation === location.value ? 'fb-filter-tab-active' : ''}"
onclick={() => { filterLocation = location.value; }}
aria-pressed={filterLocation === location.value}
>{location.label}</button>
{/each}
</div>
</div>
{/if}

{#if filteredItems().length > 0}
<div class="fb-list-header">{statusLabel()} ({filteredItems().length}{hasActiveFilters() ? ' filtered' : ''})</div>
<div class="fb-list">
{#each filteredItems() as item (item.id)}
<div class="fb-item" data-feedback-id={item.id} class:fb-item-inprogress={item.status === 'in-progress'} class:fb-item-closed={item.resolved}>

<!-- Meta row: badges + location -->
<div class="fb-item-meta">
{#if !item.resolved}
<!-- Inline type/priority selects for live triage editing -->
<select
	class="fb-triage-select fb-triage-select--type"
	value={item.type ?? ''}
	onchange={(e) => patchTypePriority(item.id, (e.currentTarget.value as IssueType) || null, item.priority)}
	title="Edit type"
>
	<option value="">? type</option>
	<option value="bug">🐛 Bug</option>
	<option value="feature">✨ Feature</option>
	<option value="improvement">🎨 UX</option>
</select>
<select
	class="fb-triage-select fb-triage-select--priority"
	value={item.priority ?? ''}
	onchange={(e) => patchTypePriority(item.id, item.type, (e.currentTarget.value as IssuePriority) || null)}
	title="Edit priority"
>
	<option value="">? pri</option>
	<option value="critical">🔴 Critical</option>
	<option value="high">🟠 High</option>
	<option value="medium">🟡 Medium</option>
	<option value="low">🔵 Low</option>
</select>
{:else}
{#if item.type}
<span class="fb-badge fb-badge-type" style="--badge-color:{TYPE_META[item.type].color}">
{TYPE_META[item.type].emoji} {TYPE_META[item.type].label}
</span>
{:else}
<span class="fb-badge fb-badge-untriaged">? Needs triage</span>
{/if}
{#if item.priority}
<span class="fb-badge fb-badge-priority" style="--badge-color:{PRIORITY_META[item.priority].color}">
{PRIORITY_META[item.priority].label}
</span>
{/if}
{/if}
{#if item.status === 'in-progress'}
<span class="fb-badge fb-badge-inprogress">In progress</span>
{/if}
{#if item.resolved}
<span class="fb-badge fb-badge-status-done">{item.status === 'wont-fix' ? "Won't fix" : 'Resolved'}</span>
{/if}
{#if item.status === 'resolved' && !isVerifiedResolved(item)}
<span class="fb-badge fb-badge-needscheck">⏳ Needs your check</span>
{/if}
{#if isVerifiedResolved(item)}
<span class="fb-badge fb-badge-verified">☑ Done</span>
{/if}
{#if item.impact}
<span class="fb-badge fb-badge-meta">Impact: {IMPACT_META[item.impact]}</span>
{/if}
{#if item.frequency}
<span class="fb-badge fb-badge-meta">Freq: {FREQUENCY_META[item.frequency]}</span>
{/if}
{#if item.editedAt && isTriage(item) === false}
<span class="fb-badge fb-badge-edited">edited</span>
{/if}
<span class="fb-item-id">{item.id}</span>
<span class="fb-item-loc">{item.tab}{item.subtab ? '/' + item.subtab : ''}</span>
</div>

<!-- Description or inline edit -->
{#if editingId === item.id}
<div class="fb-edit-row">
<!-- Edit subtabs (frwc) -->
<div class="fb-edit-tabs">
<button class="fb-edit-tab {editSubtabMode === 'edit' ? 'fb-edit-tab--active' : ''}" onclick={() => (editSubtabMode = 'edit')}>✎ Edit</button>
<button class="fb-edit-tab {editSubtabMode === 'log' ? 'fb-edit-tab--active' : ''}" onclick={() => (editSubtabMode = 'log')}>📋 Log</button>
<button class="fb-edit-tab {editSubtabMode === 'notes' ? 'fb-edit-tab--active' : ''}" onclick={() => (editSubtabMode = 'notes')}>📝 Notes</button>
</div>

{#if editSubtabMode === 'edit'}
<!-- Edit tab -->
<div class="fb-edit-fields">
<div>
<label class="fb-edit-label" for={`edit-tab-${item.id}`}>Tab</label>
<select id={`edit-tab-${item.id}`} class="fb-edit-select" bind:value={editTab}>
<option value="">Select a tab…</option>
{#each tabOptions() as tab (tab.value)}
<option value={tab.value}>{tab.label}</option>
{/each}
</select>
</div>
<div>
<label class="fb-edit-label" for={`edit-subtab-${item.id}`}>Subtab</label>
<select id={`edit-subtab-${item.id}`} class="fb-edit-select" bind:value={editSubtab}>
<option value="">(none)</option>
{#each subtabOptions() as subtab (subtab.value)}
<option value={subtab.value}>{subtab.label}</option>
{/each}
</select>
</div>
</div>
<label class="fb-edit-label" for={`edit-desc-${item.id}`}>Description</label>
<textarea
id={`edit-desc-${item.id}`}
class="fb-edit-input"
bind:value={editDraft}
rows={3}
onkeydown={(e) => {
if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveEdit(item); }
if (e.key === 'Escape') cancelEdit();
}}
></textarea>
{#if isTriage(item) && !item.resolved}
<div class="fb-edit-warn">⚠ Editing description resets type &amp; priority — Copilot will re-classify.</div>
{/if}
<!-- Related issues (ah7c) -->
<div class="fb-related-section">
<label class="fb-edit-label" for={`edit-related-${item.id}`}>🔗 Related Issues</label>
{#if editRelatedDraft.length > 0}
<div class="fb-related-chips">
{#each editRelatedDraft as relId (relId)}
{@const relItem = getRelatedItem(relId)}
<span class="fb-related-chip">
<span class="fb-related-chip-id">{relId.split('-').pop()}</span>
{#if relItem}<span class="fb-related-chip-desc">{relItem.description.slice(0, 35)}{relItem.description.length > 35 ? '…' : ''}</span>{/if}
<button class="fb-related-chip-remove" onclick={() => removeRelatedId(relId)} aria-label="Remove">×</button>
</span>
{/each}
</div>
{/if}
<div class="fb-related-search-wrap">
<input class="fb-related-search" id={`edit-related-${item.id}`} type="text" placeholder="Search issues to link…" bind:value={editRelatedSearch} />
{#if relatedSearchResults().length > 0}
<div class="fb-related-results">
{#each relatedSearchResults() as result (result.id)}
<button class="fb-related-result" onclick={() => addRelatedId(result.id)}>
<span class="fb-related-result-id">{result.id.split('-').pop()}</span>
<span class="fb-related-result-desc">{result.description.slice(0, 60)}{result.description.length > 60 ? '…' : ''}</span>
</button>
{/each}
</div>
{/if}
</div>
</div>
<div class="fb-edit-actions">
<button class="fb-action-btn" onclick={cancelEdit}>Cancel</button>
<button class="fb-action-btn fb-action-resolve" onclick={() => saveEdit(item)}>Save</button>
</div>

{:else if editSubtabMode === 'log'}
<!-- Issue Log tab -->
{@const linkedFrom = items.filter((i) => i.relatedIds?.includes(item.id))}
{@const linkedTo = editRelatedDraft.map((id) => getRelatedItem(id)).filter(Boolean) as Issue[]}
{#if linkedFrom.length === 0 && linkedTo.length === 0}
<div class="fb-log-empty">No linked issues yet. Use the Edit tab to link related issues.</div>
{:else}
{#if linkedTo.length > 0}
<div class="fb-log-section">
<div class="fb-log-section-title">Links to:</div>
{#each linkedTo as rel (rel.id)}
<div class="fb-log-item">
<span class="fb-log-item-id">{rel.id.split('-').pop()}</span>
{#if rel.type}<span style="--badge-color:{TYPE_META[rel.type]?.color}" class="fb-badge fb-badge-type">{TYPE_META[rel.type]?.emoji}</span>{/if}
<span class="fb-log-item-desc">{rel.description.slice(0, 70)}{rel.description.length > 70 ? '…' : ''}</span>
</div>
{/each}
</div>
{/if}
{#if linkedFrom.length > 0}
<div class="fb-log-section">
<div class="fb-log-section-title">Referenced by:</div>
{#each linkedFrom as rel (rel.id)}
<div class="fb-log-item">
<span class="fb-log-item-id">{rel.id.split('-').pop()}</span>
{#if rel.type}<span style="--badge-color:{TYPE_META[rel.type]?.color}" class="fb-badge fb-badge-type">{TYPE_META[rel.type]?.emoji}</span>{/if}
<span class="fb-log-item-desc">{rel.description.slice(0, 70)}{rel.description.length > 70 ? '…' : ''}</span>
</div>
{/each}
</div>
{/if}
{/if}
<div class="fb-edit-actions">
<button class="fb-action-btn" onclick={cancelEdit}>Close</button>
<button class="fb-action-btn fb-action-resolve" onclick={() => saveEdit(item)}>Save</button>
</div>

{:else if editSubtabMode === 'notes'}
<!-- Notes / Memory tab -->
<label class="fb-edit-label" for={`edit-notes-${item.id}`}>General Notes / Memory</label>
<textarea
id={`edit-notes-${item.id}`}
class="fb-edit-input"
bind:value={editNotesDraft}
rows={5}
placeholder="Add context, research notes, or memory updates about this issue…"
onkeydown={(e) => { if (e.key === 'Escape') cancelEdit(); }}
></textarea>
<div class="fb-edit-actions">
<button class="fb-action-btn" onclick={cancelEdit}>Cancel</button>
<button class="fb-action-btn fb-action-resolve" onclick={() => saveEdit(item)}>Save</button>
</div>
{/if}
</div>
{:else}
<div class="fb-item-desc">{item.description}</div>
{#if item.notes}
<div class="fb-item-notes">📝 {item.notes}</div>
{/if}
{#if item.relatedIds && item.relatedIds.length > 0}
<div class="fb-item-related">
<span class="fb-item-related-label">🔗</span>
{#each item.relatedIds as relId (relId)}
<span class="fb-item-related-chip">{relId.split('-').pop()}</span>
{/each}
</div>
{/if}
{#if item.resolvedNote || item.fixedNote}
<div class="fb-item-resolved-note">✓ {item.resolvedNote || item.fixedNote}</div>
{/if}
{#if (item.resolved || item.status === 'fixed' || item.status === 'resolved') && (item.pageUrl || item.tab)}
{@const specificUrl = item.pageUrl && item.pageUrl !== '/' ? item.pageUrl : null}
{@const tabRoute = !specificUrl ? (item.tab === 'social' ? '/social' : item.tab === 'goals' ? '/goals' : item.tab === 'career' ? '/career' : item.tab === 'mood' ? '/mood' : item.tab === 'journal' ? '/journal' : item.tab === 'habits' ? '/habits' : item.tab === 'summary' ? '/summary' : null) : null}
{@const href = specificUrl || (tabRoute ? `${tabRoute}${item.subtab ? '?subtab=' + item.subtab : ''}` : null)}
{#if href}
<div class="fb-item-resolution-breadcrumb">
<span class="fb-resolution-icon">✓ Fixed in:</span>
<a
	class="fb-item-page-link"
	{href}
	onclick={(e) => {
		// Same-tab nav with a breadcrumb back to this exact item — opening a
		// new tab leaves the widget stranded in the original tab and forces
		// the user to re-find the issue (jxgy). Persist the focus id so the
		// widget reopens scrolled to the same row after navigation.
		try {
			sessionStorage.setItem(
				'ritual_feedback_pending_focus',
				JSON.stringify({ id: item.id, ts: Date.now() })
			);
		} catch {
			/* no-op */
		}
		// Allow the default navigation; if the user middle-clicks or
		// modifier-clicks, sessionStorage just gets ignored after 5 min.
		void e;
	}}
>{href}</a>
</div>
{/if}
{/if}
{#if item.reproHint || item.viewport || item.pageUrl}
<div class="fb-item-submeta">
{#if item.reproHint}<span>↺ {item.reproHint}</span>{/if}
{#if item.viewport}<span>• {item.viewport}</span>{/if}
{#if item.pageUrl}<span>• {item.pageUrl}</span>{/if}
</div>
{/if}
{/if}

<!-- Action row (shown only when not editing) -->
{#if editingId !== item.id}
<div class="fb-item-triage">
<div class="fb-item-actions">
{#if item.resolved || item.status === 'fixed'}
{#if item.status === 'resolved' || item.status === 'fixed'}
{#if isVerifiedResolved(item)}
<button class="fb-action-btn fb-action-verified" onclick={() => unverifyResolvedItem(item.id)} title="Mark as not done yet">☑ Done</button>
{:else}
<button class="fb-action-btn fb-action-verify" onclick={() => verifyResolvedItem(item.id)} title="Mark as done after you verify the change">☐ Done</button>
{/if}
{/if}
{#if item.resolved || item.status === 'fixed'}
<button class="fb-action-btn fb-action-reopen" onclick={() => reopenItem(item.id)} title="Reopen issue">↺ Reopen</button>
<button class="fb-action-btn fb-action-wontfix" onclick={() => wontFixItem(item.id)} title="Won't fix — not needed">✕ Won't fix</button>
<button class="fb-action-btn fb-action-edit" onclick={() => startEdit(item)} title="Edit resolved issue">✎ Edit</button>
<button class="fb-action-btn fb-action-reopen" onclick={() => reopenAndEdit(item)} title="Reopen and edit now">↺+✎</button>
{/if}
{:else}
{#if item.type === 'bug' || item.type === 'improvement'}
<button class="fb-action-btn fb-action-fix" onclick={() => requestFix(item)} title="Copy fix command for ritual-debugger">🔧</button>
{:else if item.type === 'feature'}
<button class="fb-action-btn fb-action-build" onclick={() => requestBuild(item)} title="Copy build command for this feature">🏗️</button>
{/if}
<button class="fb-action-btn fb-action-edit" onclick={() => startEdit(item)} title="Edit description">✎</button>
<button class="fb-action-btn fb-action-resolve" onclick={() => resolveItem(item.id)} title="Resolved">✓</button>
<button class="fb-action-btn fb-action-wontfix" onclick={() => wontFixItem(item.id)} title="Won't fix">✕ Won't fix</button>
{/if}
</div>
</div>
{/if}
</div>
{/each}
</div>
{:else}
<div class="fb-empty">No matching issues 🎉</div>
{/if}
</div>
{/if}
{/if}

<style>
.fb-trigger {
position: fixed; bottom: 20px; right: 20px; z-index: 9999;
background: #ffffff; color: #2f2a3d; border: 1.5px solid #8a83e5;
border-radius: 24px; padding: var(--space-2) var(--space-3-5);
font-size: var(--text-sm-md); font-weight: 700; cursor: pointer;
box-shadow: 0 6px 18px rgba(34, 27, 61, 0.18);
transition: background 0.15s, transform 0.1s, border-color 0.15s;
}
.fb-trigger:hover { background: #f2eeff; border-color: #6d66d1; transform: translateY(-1px); }

.fb-panel {
position: fixed; bottom: 64px; right: 20px; z-index: 9998;
width: min(520px, calc(100vw - 28px)); max-height: 82vh; background: #fffdfa;
border: 1px solid #d9d3ee; border-radius: var(--radius-lg);
display: flex; flex-direction: column;
box-shadow: 0 12px 30px rgba(34, 27, 61, 0.18); overflow: hidden;
color: #2f2a3d; font-size: var(--text-sm-md);
}

/* Header */
.fb-header {
display: flex; align-items: center; justify-content: space-between;
padding: var(--space-2-5) var(--space-3-5);
border-bottom: 1px solid #e8e2f7;
background: #f7f4ff; flex-shrink: 0; gap: var(--space-2);
}
.fb-header-left { display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
.fb-title { font-size: var(--text-base); font-weight: 700; white-space: nowrap; }
.fb-stats { display: flex; gap: 4px; flex-wrap: wrap; }
.fb-stat { font-size: 10px; font-weight: 600; padding: 1px 6px; border-radius: 10px; white-space: nowrap; }
.fb-stat-bug         { background: rgba(224,85,85,0.14);   color: #b44242; }
.fb-stat-feature     { background: rgba(127,119,221,0.18); color: #564fb8; }
.fb-stat-ux          { background: rgba(42,157,143,0.16);  color: #1f7c71; }
.fb-stat-null        { background: rgba(130,125,150,0.12); color: #66607b; }
.fb-close {
background: transparent; border: none; color: #655f78;
font-size: var(--text-base); cursor: pointer;
padding: 2px var(--space-1-5); border-radius: 4px; flex-shrink: 0;
}
.fb-close:hover { color: #2f2a3d; background: #efeaff; }

/* Context */
.fb-context {
padding: var(--space-1-5) var(--space-3-5); font-size: var(--text-2xs); color: #66607a;
background: #fbf9ff; border-bottom: 1px solid #ece7f8; flex-shrink: 0;
}

/* Form — simplified, no type/priority selectors */
.fb-form {
padding: var(--space-2-5) var(--space-3-5);
display: flex; flex-direction: column; gap: var(--space-2);
border-bottom: 1px solid #ece7f8; flex-shrink: 0;
}
.fb-hint { font-size: var(--text-2xs); color: #6d6685; line-height: 1.4; }
.fb-lines { display: flex; flex-direction: column; gap: var(--space-1-5); }
.fb-line-row { display: flex; align-items: flex-start; gap: var(--space-1-5); padding-top: 5px; }
.fb-bullet { color: #6d66d1; font-size: var(--text-md); flex-shrink: 0; line-height: 1; }
.fb-line-input {
flex: 1; background: #ffffff; color: #2f2a3d;
border: 1px solid #cdc7e8; border-radius: 6px;
padding: var(--space-1-5) 9px; font-size: var(--text-sm); outline: none;
resize: none; overflow: hidden; min-height: 30px;
font-family: inherit; line-height: 1.4;
}
.fb-line-input:focus { border-color: #6d66d1; }
.fb-line-input::placeholder { color: #9a94ae; }
.fb-form-footer { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); }
.fb-add-btn {
background: #fcfbff; border: 1px dashed #b8b1e2;
color: #645d81; border-radius: 6px; padding: var(--space-1) var(--space-2-5);
font-size: var(--text-2xs); cursor: pointer;
}
.fb-add-btn:hover { border-color: #6d66d1; color: #3d3656; background: #f4f1ff; }
.fb-submit-row { display: flex; align-items: center; gap: var(--space-2); }
.fb-msg { font-size: var(--text-2xs); color: #675f84; }
.fb-submit {
background: #6d66d1; color: #fff; border: none; border-radius: 6px;
padding: 7px var(--space-4); font-size: var(--text-sm); font-weight: 600; cursor: pointer;
}
.fb-submit:hover:not(:disabled) { background: #5f58c1; }
.fb-submit:disabled { opacity: 0.5; cursor: not-allowed; }

.fb-filter-toggle-row {
display: flex;
align-items: center;
justify-content: space-between;
gap: var(--space-1-5);
padding: var(--space-1-5) var(--space-3-5);
border-top: 1px solid #efebf9;
flex-shrink: 0;
}
.fb-filter-toggle-btn {
background: #f8f5ff;
border: 1px solid #d2ccef;
color: #5f5879;
border-radius: 6px;
font-size: var(--text-2xs);
font-weight: 700;
letter-spacing: 0.03em;
text-transform: uppercase;
padding: 6px var(--space-2-5);
cursor: pointer;
white-space: nowrap;
}
.fb-filter-toggle-btn:hover { color: #3d3656; border-color: #b5addf; background: #f0ebff; }

/* List controls */
.fb-controls {
display: flex;
flex-direction: column;
gap: var(--space-1-5);
padding: var(--space-2) var(--space-3-5) var(--space-1-5);
border-top: none;
flex-shrink: 0;
}
.fb-controls-main {
display: grid;
grid-template-columns: auto 1fr;
gap: var(--space-1-5);
align-items: center;
}
.fb-controls-selects {
display: grid;
grid-template-columns: 1fr 1fr;
gap: var(--space-1-5);
}
.fb-status-toggle {
display: inline-flex;
border: 1px solid #c8c2ea;
border-radius: 6px;
overflow: hidden;
background: #f9f7ff;
}
.fb-status-btn {
background: transparent;
border: none;
border-right: 1px solid #d4ceef;
color: #5f5879;
font-size: var(--text-2xs);
font-weight: 700;
padding: 6px var(--space-2-5);
letter-spacing: 0.03em;
text-transform: uppercase;
cursor: pointer;
}
.fb-status-btn:last-child { border-right: none; }
.fb-status-btn:hover { color: #3d3656; background: #ece7ff; }
/* mbz5: use border-bottom underline + color shift instead of solid bg fill — less visually jarring */
.fb-status-btn-active { color: #2f2a3d; background: #f0edfd; border-bottom: 2px solid #7d77d4; }
.fb-status-btn-count { opacity: 0.7; font-weight: 600; margin-left: 2px; letter-spacing: 0; text-transform: none; }
.fb-search-row {
display: grid;
grid-template-columns: 1fr auto;
gap: var(--space-1-5);
align-items: center;
}
.fb-search-wrap,
.fb-sort-wrap { display: block; }
.fb-clear-btn {
background: #f8f5ff;
border: 1px solid #d2ccef;
color: #5f5879;
border-radius: 6px;
font-size: var(--text-2xs);
font-weight: 700;
letter-spacing: 0.03em;
text-transform: uppercase;
padding: 7px var(--space-2-5);
cursor: pointer;
white-space: nowrap;
}
.fb-clear-btn:hover:not(:disabled) { color: #3d3656; border-color: #b5addf; background: #f0ebff; }
.fb-clear-btn:disabled { opacity: 0.55; cursor: not-allowed; }
.fb-clear-btn--compact { padding: 6px var(--space-2); }
.fb-control-label {
display: block;
font-size: 10px;
font-weight: 700;
letter-spacing: 0.03em;
text-transform: uppercase;
color: #6e6787;
margin-bottom: 2px;
}
.fb-search-input,
.fb-sort-select {
width: 100%;
background: #ffffff;
border: 1px solid #cdc7e8;
border-radius: 6px;
color: #2f2a3d;
font-size: var(--text-sm);
padding: 6px 9px;
box-sizing: border-box;
}
.fb-search-input::placeholder { color: #9a94ae; }
.fb-search-input:focus,
.fb-sort-select:focus { outline: none; border-color: #6d66d1; }
.fb-visually-hidden {
position: absolute;
width: 1px;
height: 1px;
padding: 0;
margin: -1px;
overflow: hidden;
clip: rect(0, 0, 0, 0);
white-space: nowrap;
border: 0;
}

/* Filters */
.fb-filters-wrap {
border-top: 1px solid #efebf9;
flex-shrink: 0;
}
.fb-filters {
display: flex; gap: 6px; padding: var(--space-1-5) var(--space-3-5) var(--space-1);
overflow-x: auto; overflow-y: hidden;
scrollbar-width: thin;
flex-shrink: 0;
}
.fb-filters::-webkit-scrollbar { height: 6px; }
.fb-filters::-webkit-scrollbar-thumb { background: #d4ceef; border-radius: 99px; }
.fb-filter-tab {
background: #f5f2ff; border: 1px solid #dfdaf3; color: #5f5879;
font-size: var(--text-2xs); font-weight: 700;
padding: 5px var(--space-2-5); border-radius: 999px;
cursor: pointer; text-transform: uppercase; letter-spacing: 0.04em;
white-space: nowrap; flex: 0 0 auto;
}
.fb-filter-tab:hover { color: #3d3656; border-color: #b8b1e2; background: #ede8ff; }
.fb-filter-tab-active { color: #2f2a3d; background: #ddd8fb; border-color: #a9a2df; }

/* List */
.fb-list-header {
padding: var(--space-1-5) var(--space-3-5) var(--space-1);
font-size: var(--text-2xs); font-weight: 600;
color: #655f7d; text-transform: uppercase; letter-spacing: 0.05em; flex-shrink: 0;
}
.fb-list {
overflow-y: auto; flex: 1; min-height: 0;
padding: var(--space-1) var(--space-3-5) var(--space-3);
display: flex; flex-direction: column; gap: var(--space-2);
}
.fb-empty { padding: var(--space-4) var(--space-3-5); font-size: var(--text-sm); color: #6f6889; text-align: center; }

/* Item cards */
.fb-item {
background: #ffffff; border: 1px solid #dfdaf2;
border-radius: 8px; padding: 7px var(--space-2-5);
display: flex; flex-direction: column; gap: 5px;
}
.fb-item-inprogress { border-color: rgba(42,157,143,0.35); background: rgba(42,157,143,0.07); }
.fb-item-closed { opacity: 0.92; border-color: rgba(130,125,150,0.22); }
:global(.fb-item--focused) {
	box-shadow: 0 0 0 3px rgba(90, 90, 224, 0.35);
	transition: box-shadow 0.4s ease;
}
.fb-item-meta { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }

/* Inline triage selects */
.fb-triage-select {
	font-size: var(--text-xs);
	font-weight: 600;
	padding: 1px var(--space-1);
	border-radius: var(--radius-sm);
	border: 1px solid var(--br);
	background: var(--bg2);
	color: var(--tx2);
	cursor: pointer;
	height: 20px;
	max-width: 90px;
}
.fb-triage-select:hover { border-color: var(--b400); }
.fb-triage-select--type { max-width: 100px; }
.fb-triage-select--priority { max-width: 90px; }

/* Badges */
.fb-badge { font-size: 10px; font-weight: 600; padding: 1px 6px; border-radius: 4px; white-space: nowrap; }
.fb-badge-type {
background: color-mix(in srgb, var(--badge-color) 18%, transparent);
color: var(--badge-color);
border: 1px solid color-mix(in srgb, var(--badge-color) 30%, transparent);
}
.fb-badge-priority {
background: color-mix(in srgb, var(--badge-color) 12%, transparent);
color: var(--badge-color);
border: 1px solid color-mix(in srgb, var(--badge-color) 25%, transparent);
}
.fb-badge-untriaged { background: rgba(130,125,150,0.09); color: #66607b; border: 1px dashed rgba(130,125,150,0.2); }
.fb-badge-inprogress { background: rgba(42,157,143,0.15); color: #1f7c71; border: 1px solid rgba(42,157,143,0.28); }
.fb-badge-status-done { background: rgba(130,125,150,0.09); color: #66607b; border: 1px solid rgba(130,125,150,0.2); }
.fb-badge-needscheck { background: rgba(221,119,51,0.12); color: #a95a21; border: 1px solid rgba(221,119,51,0.28); }
.fb-badge-verified { background: rgba(29,158,117,0.12); color: #1d8c69; border: 1px solid rgba(29,158,117,0.28); }
.fb-badge-meta { background: rgba(109,102,209,0.09); color: #5d56a6; border: 1px solid rgba(109,102,209,0.2); }
.fb-badge-edited { background: rgba(200,160,32,0.1); color: #c8a020; border: 1px solid rgba(200,160,32,0.2); font-style: italic; }

.fb-item-id { font-size: 10px; color: #6f6888; margin-left: auto; font-weight: 600; font-family: monospace; white-space: nowrap; }
.fb-item-loc { font-size: 10px; color: #6f6888; white-space: nowrap; }
.fb-item-desc { font-size: var(--text-sm); color: #2f2a3d; line-height: 1.38; }
.fb-item-resolved-note {
	font-size: var(--text-xs);
	color: #2a7a5a;
	background: #eaf7f0;
	border-radius: 4px;
	padding: 4px 8px;
	margin-top: 4px;
	line-height: 1.35;
}
.fb-item-page-link {
	font-size: 11px;
	color: #5a5ae0;
	text-decoration: none;
	display: inline-block;
	margin-top: 3px;
}
.fb-item-page-link:hover { text-decoration: underline; }
.fb-item-resolution-breadcrumb {
	font-size: 11px;
	display: flex;
	align-items: center;
	gap: 6px;
	margin-top: 6px;
	padding: 5px 0;
	border-top: 1px solid #e8e2f7;
	padding-top: 6px;
}
.fb-resolution-icon {
	color: #1d8c69;
	font-weight: 600;
}
.fb-item-submeta {
	font-size: 10px;
	color: #6f6888;
	display: flex;
	gap: 6px;
	flex-wrap: wrap;
}

/* Inline edit */
.fb-edit-row { display: flex; flex-direction: column; gap: 5px; }
.fb-edit-fields { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-1-5); margin-bottom: var(--space-1-5); }
.fb-edit-fields > div { display: flex; flex-direction: column; gap: 3px; }
.fb-edit-label { font-size: 10px; font-weight: 600; color: #66607a; text-transform: uppercase; letter-spacing: 0.03em; }
.fb-edit-select {
width: 100%; background: #ffffff; color: #2f2a3d;
border: 1px solid #bdb6e6; border-radius: 6px;
padding: 6px 9px; font-size: var(--text-sm);
outline: none; font-family: inherit;
box-sizing: border-box;
cursor: pointer;
}
.fb-edit-select:focus { border-color: #6d66d1; }
.fb-edit-input {
width: 100%; background: #ffffff; color: #2f2a3d;
border: 1px solid #bdb6e6; border-radius: 6px;
padding: var(--space-1-5) 9px; font-size: var(--text-sm);
outline: none; resize: vertical; font-family: inherit;
box-sizing: border-box;
}
.fb-edit-input:focus { border-color: #6d66d1; }
.fb-edit-warn {
font-size: 10px; color: #8f7010; background: rgba(200,160,32,0.1);
border: 1px solid rgba(200,160,32,0.3); border-radius: 4px;
padding: 3px 7px; line-height: 1.4;
}
.fb-edit-actions { display: flex; justify-content: flex-end; gap: 4px; }

/* Edit subtabs (frwc) */
.fb-edit-tabs { display: flex; gap: 2px; border-bottom: 1px solid #e8e2f7; padding-bottom: var(--space-1); margin-bottom: var(--space-1); }
.fb-edit-tab { background: transparent; border: none; color: #6d6685; font-size: var(--text-xs); font-weight: 600; padding: 4px var(--space-2); border-radius: 4px 4px 0 0; cursor: pointer; }
.fb-edit-tab:hover { color: #3d3656; background: #f0ebff; }
.fb-edit-tab--active { color: #3d3656; background: #ede8ff; border-bottom: 2px solid #6d66d1; }

/* Related issues (ah7c) */
.fb-related-section { display: flex; flex-direction: column; gap: 5px; margin-top: var(--space-1); }
.fb-related-chips { display: flex; flex-wrap: wrap; gap: 5px; }
.fb-related-chip { display: inline-flex; align-items: center; gap: 4px; background: rgba(109,102,209,0.1); border: 1px solid rgba(109,102,209,0.28); border-radius: 999px; padding: 2px 7px; font-size: 10px; }
.fb-related-chip-id { font-family: monospace; font-weight: 700; color: #5d56a6; }
.fb-related-chip-desc { color: #4a4568; max-width: 110px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fb-related-chip-remove { background: none; border: none; color: #8f87b5; cursor: pointer; font-size: 12px; padding: 0; line-height: 1; }
.fb-related-chip-remove:hover { color: #e05555; }
.fb-related-search-wrap { position: relative; }
.fb-related-search { width: 100%; background: #ffffff; color: #2f2a3d; border: 1px solid #bdb6e6; border-radius: 6px; padding: 5px 9px; font-size: var(--text-xs); outline: none; font-family: inherit; box-sizing: border-box; }
.fb-related-search:focus { border-color: #6d66d1; }
.fb-related-search::placeholder { color: #9a94ae; }
.fb-related-results { position: absolute; top: calc(100% + 2px); left: 0; right: 0; background: #ffffff; border: 1px solid #d2ccef; border-radius: 6px; box-shadow: 0 4px 12px rgba(34,27,61,0.12); z-index: 100; overflow: hidden; }
.fb-related-result { display: flex; align-items: baseline; gap: 6px; width: 100%; background: none; border: none; border-bottom: 1px solid #f0ebf8; text-align: left; padding: 6px 9px; font-size: var(--text-xs); cursor: pointer; color: #2f2a3d; }
.fb-related-result:last-child { border-bottom: none; }
.fb-related-result:hover { background: #f4f1ff; }
.fb-related-result-id { font-family: monospace; font-weight: 700; color: #5d56a6; flex-shrink: 0; }
.fb-related-result-desc { color: #4a4568; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* Issue log tab */
.fb-log-empty { font-size: var(--text-xs); color: #6f6888; padding: var(--space-2) 0; }
.fb-log-section { display: flex; flex-direction: column; gap: 5px; margin-bottom: var(--space-1-5); }
.fb-log-section-title { font-size: 10px; font-weight: 700; color: #66607a; text-transform: uppercase; letter-spacing: 0.04em; }
.fb-log-item { display: flex; align-items: baseline; gap: 5px; padding: 4px 0; border-bottom: 1px solid #f0ebf8; font-size: var(--text-xs); }
.fb-log-item-id { font-family: monospace; font-weight: 700; color: #5d56a6; flex-shrink: 0; }
.fb-log-item-desc { color: #4a4568; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }

/* Notes + related display in item view */
.fb-item-notes { font-size: var(--text-xs); color: #5a5478; background: #f7f4ff; border-radius: 4px; padding: 4px 8px; margin-top: 3px; line-height: 1.4; border: 1px solid rgba(109,102,209,0.15); }
.fb-item-related { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 4px; align-items: center; }
.fb-item-related-label { font-size: 10px; color: #66607a; font-weight: 600; }
.fb-item-related-chip { font-size: 10px; font-family: monospace; background: rgba(109,102,209,0.1); color: #5d56a6; border: 1px solid rgba(109,102,209,0.22); border-radius: 999px; padding: 1px 6px; }

/* Triage + actions row */
.fb-item-triage { display: flex; align-items: center; justify-content: flex-end; gap: var(--space-2); margin-top: 2px; }
.fb-item-actions { display: flex; gap: 3px; }
.fb-action-btn {
background: #f8f5ff; border: 1px solid #d2ccef;
color: #5f5879; border-radius: 4px; padding: 2px 6px;
font-size: 10px; cursor: pointer; white-space: nowrap;
}
.fb-action-btn:hover     { color: #3d3656; border-color: #b5addf; background: #f0ebff; }
.fb-action-edit:hover    { color: #5f58c1; border-color: rgba(109,102,209,0.5); }
.fb-action-resolve:hover { color: #1D9E75; border-color: #1D9E75; }
.fb-action-wontfix { color: #8b5cf6; border-color: rgba(139,92,246,0.3); }
.fb-action-wontfix:hover { color: #7c3aed; border-color: rgba(124,58,237,0.5); background: rgba(139,92,246,0.08); }
.fb-action-reopen:hover  { color: #dd7733; border-color: #dd7733; }
.fb-action-verify { color: #a95a21; border-color: rgba(221,119,51,0.38); }
.fb-action-verify:hover { color: #8d4918; border-color: rgba(221,119,51,0.6); background: rgba(221,119,51,0.1); }
.fb-action-verified { color: #1d8c69; border-color: rgba(29,158,117,0.38); }
.fb-action-verified:hover { color: #14654c; border-color: rgba(29,158,117,0.58); background: rgba(29,158,117,0.1); }

/* Header right side */
.fb-header-right { display: flex; align-items: center; gap: 4px; }
.fb-header-action {
background: #f8f5ff; border: 1px solid #d2ccef;
color: #5f5879; border-radius: 4px; padding: 2px 7px;
font-size: 13px; cursor: pointer; line-height: 1.4;
}
.fb-header-action:hover { color: #c27b1d; border-color: rgba(232,160,64,0.45); background: rgba(232,160,64,0.1); }
/* Fix + Build buttons */
.fb-action-fix   { color: #b96f13; border-color: rgba(232,160,64,0.35); }
.fb-action-fix:hover   { color: #c97b1a; border-color: rgba(232,160,64,0.55); background: rgba(232,160,64,0.11); }
.fb-action-build { color: #2f8a6f; border-color: rgba(47,138,111,0.35); }
.fb-action-build:hover { color: #237760; border-color: rgba(47,138,111,0.55); background: rgba(47,138,111,0.09); }

@media (max-width: 560px) {
.fb-trigger { bottom: 12px; right: 10px; }
.fb-panel { right: 10px; bottom: 56px; width: calc(100vw - 20px); }
.fb-controls-main { grid-template-columns: 1fr; }
}
</style>
