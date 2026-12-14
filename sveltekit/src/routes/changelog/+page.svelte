<script lang="ts">
	import { onMount } from 'svelte';

	interface FeedbackItem {
		id: string;
		description: string;
		type: string | null;
		priority: string | null;
		status: string;
		resolved: boolean;
		resolvedNote?: string;
		fixedNote?: string;
		tab?: string;
		createdAt: string;
		verifiedResolved?: boolean;
		fixedAt?: string;
		/** 2idb: an agent is actively working on this issue right now —
		 *  surfaced as a 🔧 badge so the user knows not to edit it mid-fix. */
		inProgress?: boolean;
		/** 2idb: short note an agent leaves while in progress
		 *  ("starting batch 25", "investigating"). */
		inProgressNote?: string;
		/** 2idb: when the agent claimed this issue (ISO string). */
		inProgressAt?: string;
	}

	// Helper to check if an issue is considered resolved/fixed
	function isResolved(item: FeedbackItem): boolean {
		return item.resolved === true || item.status === 'fixed' || item.status === 'resolved';
	}

	// Helper to extract short issue number from full ID (e.g., "fb-1776971918816-0fit" -> "0fit")
	function getIssueNumber(id: string): string {
		const parts = id.split('-');
		return parts[parts.length - 1] || '';
	}

	// qqvf: render description text with `[a-z0-9]{4}` short IDs that
	// match another known issue rendered as a clickable link. Returns
	// safe HTML — non-link text is HTML-escaped, only the matched short
	// IDs get a tiny <a> with #issue-{id} hash anchor. The render is
	// purely display; clicking just scrolls to the referenced issue
	// (which the issue list already renders identifiable rows for).
	function escapeHtml(s: string): string {
		return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
	}
	function describeWithCrossRefs(desc: string): string {
		const knownShortIds = new Set(feedbackItems.map((i) => getIssueNumber(i.id)));
		// Match standalone 4-char alphanumeric tokens (with optional `#` prefix)
		// that match a known issue short id. Anchor on word boundaries so
		// regular words stay untouched.
		const tokens = desc.split(/(\b#?[a-z0-9]{4}\b)/g);
		const out: string[] = [];
		for (const part of tokens) {
			const stripped = part.replace(/^#/, '');
			if (knownShortIds.has(stripped) && stripped !== getIssueNumber('')) {
				out.push(
					`<a href="#issue-${stripped}" class="devlog-issue-xref" title="Jump to #${stripped}">#${escapeHtml(stripped)}</a>`
				);
			} else {
				out.push(escapeHtml(part));
			}
		}
		return out.join('');
	}

	let changelog = $state('');
	let learnings = $state('');
	let feedbackItems = $state<FeedbackItem[]>([]);
	let activeTab: 'changelog' | 'learnings' | 'resolved' = $state('changelog');
	let loading = $state(true);
	let issueFilter = $state('all' as string);
	let issueTypeFilter = $state('all');
	let issuePriorityFilter = $state('all');
	let issueTabFilter = $state('all');
	let issueSearch = $state('');
	// apug: search + section filter for the Changelog tab.
	let changelogSearch = $state('');
	let changelogSection = $state('all' as 'all' | 'added' | 'changed' | 'fixed' | 'removed');
	let editingIssueId = $state<string | null>(null);
	let editTab = $state('');
	let editSubtab = $state('');

	onMount(async () => {
		try {
			const [devlogRes, feedbackRes] = await Promise.all([
				fetch('/api/devlog'),
				fetch('http://localhost:4000/api/feedback')
			]);
			if (devlogRes.ok) {
				const data = await devlogRes.json();
				changelog = data.changelog ?? '';
				learnings = data.learnings ?? '';
			}
			if (feedbackRes.ok) {
				feedbackItems = await feedbackRes.json();
			}
		} catch (err) {
			console.error('[devlog] failed to load:', err);
		}
		loading = false;
	});

	const resolvedItems = $derived(
		feedbackItems
			.filter(isResolved)
			.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
	);
	const openItems = $derived(
		feedbackItems
			.filter((i) => !isResolved(i))
			.sort((a, b) => {
				const pMap: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
				return (pMap[a.priority ?? ''] ?? 4) - (pMap[b.priority ?? ''] ?? 4);
			})
	);
	const filteredIssues = $derived(
		issueFilter === 'open' ? openItems :
		issueFilter === 'resolved' ? resolvedItems :
		[...openItems, ...resolvedItems]
	);
	const issueTypes = $derived(
		['bug', 'feature', 'improvement'].filter((type) => feedbackItems.some((item) => item.type === type))
	);
	const issuePriorities = $derived(
		['critical', 'high', 'medium', 'low'].filter((priority) => feedbackItems.some((item) => item.priority === priority))
	);
	const issueTabs = $derived(
		[...new Set(feedbackItems.map((item) => (item.tab ?? '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b))
	);
	const refinedIssues = $derived(
		filteredIssues.filter((item) =>
			(issueTypeFilter === 'all' || (item.type ?? '') === issueTypeFilter) &&
			(issuePriorityFilter === 'all' || (item.priority ?? '') === issuePriorityFilter) &&
			(issueTabFilter === 'all' || (item.tab ?? '') === issueTabFilter)
		)
	);
	const searchedIssues = $derived(
		issueSearch.trim() === ''
			? refinedIssues
			: refinedIssues.filter(i =>
				i.description.toLowerCase().includes(issueSearch.trim().toLowerCase()) ||
				(i.tab ?? '').toLowerCase().includes(issueSearch.trim().toLowerCase()) ||
				(i.type ?? '').toLowerCase().includes(issueSearch.trim().toLowerCase()) ||
				(i.priority ?? '').toLowerCase().includes(issueSearch.trim().toLowerCase())
			)
	);

	let issueListEl = $state<HTMLElement | null>(null);

	function setFilter(f: string) {
		issueFilter = f;
		// Scroll issue list to top when filter changes (77nu)
		if (issueListEl) {
			issueListEl.scrollTop = 0;
		}
	}

	async function refreshFeedback() {
		try {
			const feedbackRes = await fetch('http://localhost:4000/api/feedback');
			if (feedbackRes.ok) feedbackItems = await feedbackRes.json();
		} catch { /* server offline */ }
	}

	// Auto-refresh feedback every 2 seconds while on the Issues tab for live updates
	$effect(() => {
		const tab = activeTab;
		if (tab !== 'resolved') return;
		refreshFeedback();
		const interval = setInterval(refreshFeedback, 2000);
		return () => clearInterval(interval);
	});

	async function toggleVerifyIssue(item: FeedbackItem) {
		const newVerified = !(item.verifiedResolved ?? false);
		try {
			await fetch(`http://localhost:4000/api/feedback/${item.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ verifiedResolved: newVerified, resolved: newVerified })
			});
		} catch { /* server offline, still update local state */ }
		feedbackItems = feedbackItems.map(i =>
			i.id === item.id ? { ...i, verifiedResolved: newVerified, resolved: newVerified } : i
		);
	}

	async function markAsFixed(item: FeedbackItem) {
		if (isResolved(item)) return;
		try {
			await fetch(`http://localhost:4000/api/feedback/${item.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ status: 'fixed' })
			});
		} catch { /* server offline, still update local state */ }
		feedbackItems = feedbackItems.map(i =>
			i.id === item.id ? { ...i, status: 'fixed' } : i
		);
	}

	function startEditingIssue(item: FeedbackItem) {
		editingIssueId = item.id;
		editTab = item.tab ?? '';
		editSubtab = '';
	}

	function cancelEditingIssue() {
		editingIssueId = null;
		editTab = '';
		editSubtab = '';
	}

	async function saveIssueLink() {
		if (!editingIssueId) return;
		const item = feedbackItems.find(i => i.id === editingIssueId);
		if (!item) return;
		
		try {
			await fetch(`http://localhost:4000/api/feedback/${editingIssueId}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ tab: editTab || null, subtab: editSubtab || null })
			});
		} catch { /* server offline, still update local state */ }
		
		feedbackItems = feedbackItems.map(i =>
			i.id === editingIssueId ? { ...i, tab: editTab || undefined } : i
		);
		cancelEditingIssue();
	}

	function formatDateLabel(iso: string): string {
		const d = new Date(iso + 'T12:00:00');
		return d.toLocaleDateString('en-US', { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' });
	}

	function groupHtmlByDate(html: string): string {
		// Split on version card boundaries (safe because inner cards use different class)
		const parts = html.split(/<details class="devlog-version-card"/);
		if (parts.length <= 1) return html;

		// Strip orphan </div></details> tags that come from separator lines in the preamble
		const preamble = parts[0].replace(/<\/div><\/details>/g, '');
		type Card = { date: string | null; html: string };
		const cards: Card[] = parts.slice(1).map(part => {
			const m = part.match(/<span class="devlog-version-rest">[^<]* — (\d{4}-\d{2}-\d{2})/);
			return { date: m ? m[1] : null, html: '<details class="devlog-version-card"' + part };
		});

		type Group = { date: string | null; cards: Card[] };
		const groups: Group[] = [];
		for (const card of cards) {
			const last = groups[groups.length - 1];
			if (last && last.date !== null && last.date === card.date) {
				last.cards.push(card);
			} else {
				groups.push({ date: card.date, cards: [card] });
			}
		}

		let result = preamble;
		for (const group of groups) {
			if (group.date) {
				const dateLabel = formatDateLabel(group.date);
				// ze6f: dates are not collapsible — render a static header so all
				// version cards under that date are always visible.
				result += `<section class="devlog-date-group">`;
				result += `<div class="devlog-date-summary"><span class="devlog-date-label">${dateLabel}</span></div>`;
				result += `<div class="devlog-date-body">`;
				for (const card of group.cards) result += card.html;
				result += '</div></section>';
			} else {
				for (const card of group.cards) result += card.html;
			}
		}
		return result;
	}

	// Ensure each `## [version]` heading (after the first) is preceded by a `---`
	// separator so the renderer always closes the previous version card. Without
	// this, missing separators in CHANGELOG.md cause version cards to nest
	// (e.g. 2.0.46 rendered inside 2.0.47). t5th / hl2p.
	function ensureVersionSeparators(md: string): string {
		const lines = md.split('\n');
		const out: string[] = [];
		let seenFirstVersion = false;
		for (const line of lines) {
			const isVersionHeading = /^## \[/.test(line);
			if (isVersionHeading && seenFirstVersion) {
				let j = out.length - 1;
				while (j >= 0 && out[j].trim() === '') j--;
				if (j < 0 || out[j].trim() !== '---') {
					out.push('');
					out.push('---');
					out.push('');
				}
			}
			if (isVersionHeading) seenFirstVersion = true;
			out.push(line);
		}
		return out.join('\n');
	}

	function renderMd(src: string, entriesOpen = true): string {
		const openAttr = entriesOpen ? ' open' : '';
		let versionCardIndex = 0;
		// 8brc / g0km: pre-escape `<`, `>`, and `&` in the entire markdown
		// source BEFORE we inject any of our own HTML. Any `<details>` or
		// `<span>` strings the user wrote in the changelog (in backticks or
		// not) survive as text. Subsequent regex replacements add real HTML
		// (h1/h2/details/...) using literal `<`/`>` we control, so those
		// stay live. Without this, a backticked `<details>` in the source
		// could leak into the DOM as a real <details> tag (the "weird box"
		// under Sat Apr 26) and could mis-pair with later backticks in long
		// code spans, which masked entire later version cards as text.
		const escapedSrc = ensureVersionSeparators(src)
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;');
		let html = escapedSrc
			.replace(/^#### (.+)$/gm, '<h4>$1</h4>')
			.replace(/^### (.+)$/gm, '<h3>$1</h3>')
			// Version cards (## [version]) — start COLLAPSED to fix yblf and ko5q
			.replace(/^## \[(.+?)\](.*)$/gm, '<details class="devlog-version-card"><summary class="devlog-version-summary"><span class="devlog-version">$1</span><span class="devlog-version-rest">$2</span><span class="devlog-collapse-icon">▾</span></summary><div class="devlog-version-body">')
			.replace(/^## (.+)$/gm, '<details class="devlog-version-card"><summary class="devlog-version-summary"><span class="devlog-version">$1</span><span class="devlog-collapse-icon">▾</span></summary><div class="devlog-version-body">')
			.replace(/^# (.+)$/gm, '<h1>$1</h1>')
			.replace(/^\- (.+)$/gm, '<li>$1</li>')
			.replace(/(<li>.*<\/li>\n?)+/g, (m) => `<ul>${m}</ul>`)
			.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
			.replace(/\*(.+?)\*/g, '<em>$1</em>')
			// Inline code (single backticks, single line). Source `<` / `>`
			// are already escaped above, so we just wrap in <code>. Restrict
			// to same-line content to avoid runaway matches over multi-line
			// double-backtick code spans which previously broke parity.
			.replace(/`([^`\n]+)`/g, '<code>$1</code>')
			.replace(/^> (.+)$/gm, '<blockquote>$1</blockquote>')
			.replace(/^>$/gm, '')
			.replace(/^---$/gm, '</div></details>')
			.replace(/\n{2,}/g, '</p><p>')
			.replace(/\n/g, '<br />');
		html = html.replace(/<\/li>\s*<br\s*\/?>\s*<li>/g, '</li><li>');
		html = html.replace(/<ul>\s*<br\s*\/?>/g, '<ul>');
		html = html.replace(/<br\s*\/?>\s*<\/ul>/g, '</ul>');
		// Merge consecutive blockquotes into one
		html = html.replace(/(<blockquote>[\s\S]*?<\/blockquote>)(\s*(<br\s*\/?>|<\/p><p>)\s*<blockquote>)/g,
			(m) => m.replace(/<\/blockquote>\s*(?:<br\s*\/?>|<\/p><p>)\s*<blockquote>/g, '<br />'));
		// Repeat merge for longer chains
		for (let i = 0; i < 5; i++) {
			html = html.replace(/<\/blockquote>\s*(?:<br\s*\/?>|<\/p><p>)\s*<blockquote>/g, '<br />');
		}
		html = html.replace(/<details class="devlog-version-card">/g, () => {
			versionCardIndex += 1;
			// Open the first version card (today's date) for accessibility
			return versionCardIndex === 1 ? '<details class="devlog-version-card" open>' : '<details class="devlog-version-card">';
		});
		// Wrap each h4 + following content into a collapsible card
		html = html.replace(/<h4>(.*?)<\/h4>([\s\S]*?)(?=<h4>|<h3>|<h2>|<h1>|<details|$)/g,
			`<details class="devlog-entry-card"${openAttr}><summary class="devlog-entry-summary"><span>$1</span><span class="devlog-collapse-icon">▾</span></summary><div class="devlog-entry-body">$2</div></details>`);
		// Group version cards by date into collapsible date sections
		html = groupHtmlByDate(html);
		return html;
	}

	// apug: filter the changelog markdown source by section + search BEFORE
	// rendering. Each version block starts with `## [version]` and is
	// terminated by a `---` separator (added by ensureVersionSeparators).
	// Section headers inside a version are like `### Fixed` / `### Changed`
	// — we drop versions that don't match either filter, and within a kept
	// version we also strip non-matching `###` sections when a section
	// filter is active.
	// ov4a: changelog search now also matches dates. The literal
	// search already worked when users typed the exact `YYYY-MM-DD`
	// the changelog uses, but most people type "Apr 27" or "april
	// 27, 2026". When a query parses as a date, expand it into the
	// equivalent variants (`2026-04-27`, `apr 27`, `april 27`,
	// `2026-04`, `apr 2026`) and accept a block if any variant — or
	// the literal query — appears in the block text.
	function dateQueryVariants(raw: string): string[] {
		const q = raw.trim();
		if (!q) return [];
		// Skip purely alphabetic short strings (e.g. "fix") — only try
		// date parsing when the query has a digit or month-name token.
		if (!/\d/.test(q) && !/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(q)) {
			return [];
		}
		// `Date.parse` accepts "April 27, 2026", "Apr 27 2026", "2026-04",
		// etc. but also sometimes things we don't want. Year defaults to
		// the current year if missing.
		const withYear = /\d{4}/.test(q) ? q : `${q} ${new Date().getFullYear()}`;
		const ms = Date.parse(withYear);
		if (Number.isNaN(ms)) return [];
		const d = new Date(ms);
		const yyyy = d.getFullYear().toString();
		const mm = String(d.getMonth() + 1).padStart(2, '0');
		const dd = String(d.getDate()).padStart(2, '0');
		const monthShort = d.toLocaleString('en-US', { month: 'short' }).toLowerCase();
		const monthLong = d.toLocaleString('en-US', { month: 'long' }).toLowerCase();
		const day = String(d.getDate());
		// If the user typed just a month + year, we want to match the
		// whole month, not a specific day. Detect "no day" by checking
		// whether the original query has a 1–2 digit day token.
		const hasDay = /\b\d{1,2}\b/.test(q.replace(/\b(19|20)\d{2}\b/, ''));
		const variants = new Set<string>([
			`${yyyy}-${mm}-${dd}`,
			`${yyyy}-${mm}`,
			`${monthShort} ${day}`,
			`${monthLong} ${day}`,
			`${monthShort} ${day}, ${yyyy}`,
			`${monthLong} ${day}, ${yyyy}`,
			`${monthShort} ${yyyy}`,
			`${monthLong} ${yyyy}`
		]);
		if (!hasDay) {
			variants.delete(`${monthShort} ${day}`);
			variants.delete(`${monthLong} ${day}`);
			variants.delete(`${yyyy}-${mm}-${dd}`);
		}
		return [...variants].map((v) => v.toLowerCase());
	}

	function filterChangelog(md: string): string {
		if (!md) return md;
		const q = changelogSearch.trim().toLowerCase();
		const sec = changelogSection;
		if (!q && sec === 'all') return md;
		const dateVariants = dateQueryVariants(changelogSearch);
		const blocks = md.split(/(?=^## \[)/m);
		const kept: string[] = [];
		for (const block of blocks) {
			if (!/^## \[/.test(block)) {
				kept.push(block);
				continue;
			}
			let body = block;
			if (sec !== 'all') {
				const want = sec.toLowerCase();
				const sections = body.split(/(?=^### )/m);
				const head = sections[0];
				const matchedSections = sections
					.slice(1)
					.filter((s) => /^### ([^\n]+)/.exec(s)?.[1]?.toLowerCase().includes(want));
				if (!matchedSections.length) continue;
				body = head + matchedSections.join('');
			}
			if (q) {
				const lower = body.toLowerCase();
				const literalHit = lower.includes(q);
				const dateHit = dateVariants.some((v) => lower.includes(v));
				if (!literalHit && !dateHit) continue;
			}
			kept.push(body);
		}
		const out = kept.join('');
		return out.trim() ? out : '<!-- no matches -->';
	}

	const displayHtml = $derived(
		renderMd(
			activeTab === 'changelog'
				? filterChangelog(changelog)
				: activeTab === 'learnings'
					? learnings
					: '',
			activeTab === 'changelog'
		)
	);

	// apug: when a search/filter is active, surface the result count for
	// trust (so an empty list doesn't read as "no changelog ever").
	const changelogResultCount = $derived.by(() => {
		const q = changelogSearch.trim();
		if (!q && changelogSection === 'all') return null;
		const blocks = changelog.split(/(?=^## \[)/m).filter((b) => /^## \[/.test(b));
		const filtered = filterChangelog(changelog);
		const filteredCount = filtered.split(/(?=^## \[)/m).filter((b) => /^## \[/.test(b)).length;
		return { match: filteredCount, total: blocks.length };
	});

	function formatDate(iso: string): string {
		const d = new Date(iso);
		return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
	}

	function priorityEmoji(p: string | null): string {
		if (p === 'critical') return '🔴';
		if (p === 'high') return '🟠';
		if (p === 'medium') return '🟡';
		return '🟢';
	}

	function typeLabel(t: string | null): string {
		if (t === 'bug') return 'Bug';
		if (t === 'feature') return 'Feature';
		if (t === 'improvement') return 'Improvement';
		return 'Other';
	}

	function typeIcon(t: string | null): string {
		if (t === 'bug') return '🐛';
		if (t === 'feature') return '✨';
		if (t === 'improvement') return '💅';
		return '❓';
	}
</script>

<div class="devlog-page">
	<div class="devlog-header">
		<div class="devlog-header-top">
			<h1 class="devlog-title">Dev Log</h1>
			<div class="devlog-stats">
				<span class="devlog-stat devlog-stat--resolved">{resolvedItems.length} fixed</span>
				<span class="devlog-stat devlog-stat--open">{openItems.length} open</span>
			</div>
		</div>
		<p class="devlog-sub">What's been built, fixed, and learned.</p>
	</div>

	<div class="devlog-tabs">
		<button type="button" class="devlog-tab" class:devlog-tab--active={activeTab === 'changelog'} onclick={() => (activeTab = 'changelog')}>
			Changelog
		</button>
		<button type="button" class="devlog-tab" class:devlog-tab--active={activeTab === 'learnings'} onclick={() => (activeTab = 'learnings')}>
			Learnings
		</button>
		<button type="button" class="devlog-tab" class:devlog-tab--active={activeTab === 'resolved'} onclick={() => (activeTab = 'resolved')}>
			Issues
			{#if openItems.length > 0}
			<span class="devlog-tab-badge">{openItems.length}</span>
			{/if}
		</button>
		<button type="button" class="devlog-tab-action" title="Report issue with the dev log" data-ritual-action="feedback-open">
			💬 Report issue
		</button>
	</div>

	{#if loading}
		<p class="devlog-loading">Loading…</p>
	{:else if activeTab === 'resolved'}
		<div class="devlog-issue-filters">
			<button type="button" class="devlog-filter" class:devlog-filter--active={issueFilter === 'all'} onclick={() => setFilter('all')}>All ({openItems.length + resolvedItems.length})</button>
			<button type="button" class="devlog-filter" class:devlog-filter--active={issueFilter === 'open'} onclick={() => setFilter('open')}>Open ({openItems.length})</button>
			<button type="button" class="devlog-filter" class:devlog-filter--active={issueFilter === 'resolved'} onclick={() => setFilter('resolved')}>Resolved ({resolvedItems.length})</button>
		</div>
		<div class="devlog-issue-refiners">
			<label class="devlog-issue-refiner">
				<span class="devlog-issue-refiner-label">Type</span>
				<select class="devlog-issue-refiner-select" bind:value={issueTypeFilter} aria-label="Type filter">
					<option value="all">All types</option>
					{#each issueTypes as type (type)}
						<option value={type}>{typeLabel(type)}</option>
					{/each}
				</select>
			</label>
			<label class="devlog-issue-refiner">
				<span class="devlog-issue-refiner-label">Priority</span>
				<select class="devlog-issue-refiner-select" bind:value={issuePriorityFilter} aria-label="Priority filter">
					<option value="all">All priorities</option>
					{#each issuePriorities as priority (priority)}
						<option value={priority}>{priority}</option>
					{/each}
				</select>
			</label>
			<label class="devlog-issue-refiner">
				<span class="devlog-issue-refiner-label">Tab</span>
				<select class="devlog-issue-refiner-select" bind:value={issueTabFilter} aria-label="Tab filter">
					<option value="all">All tabs</option>
					{#each issueTabs as tab (tab)}
						<option value={tab}>{tab}</option>
					{/each}
				</select>
			</label>
		</div>
		<div class="devlog-issue-search-row">
			<input
				type="search"
				class="devlog-issue-search"
				placeholder="Search issues…"
				bind:value={issueSearch}
				aria-label="Search issues"
			/>
			{#if issueSearch.trim()}
				<span class="devlog-issue-search-count">{searchedIssues.length} result{searchedIssues.length === 1 ? '' : 's'}</span>
			{/if}
		</div>
		<div class="devlog-issue-list" bind:this={issueListEl}>
			{#each searchedIssues as item (item.id)}
				<div id={`issue-${getIssueNumber(item.id)}`} class="devlog-issue" class:devlog-issue--open={!isResolved(item)} class:devlog-issue--resolved={isResolved(item)} class:devlog-issue--inprogress={item.inProgress}>
					<div class="devlog-issue-left">
						<span class="devlog-issue-icon">{typeIcon(item.type)}</span>
					</div>
					<div class="devlog-issue-body">
						{#if item.inProgress}
							<!-- 2idb: yellow "agent working" banner so the user knows
							     not to edit this row mid-fix. -->
							<div class="devlog-issue-inprogress" title={item.inProgressAt ? `Claimed at ${formatDate(item.inProgressAt)}` : 'Agent working on this'}>
								🔧 Agent working on this{item.inProgressNote ? ` — ${item.inProgressNote}` : ''}
							</div>
						{/if}
						<!-- qqvf: parse 4-char short issue IDs in the description
						     and render them as cross-reference links. -->
						<p class="devlog-issue-desc">{@html describeWithCrossRefs(item.description)}</p>
						<div class="devlog-issue-meta">
							<span class="devlog-issue-number">#{getIssueNumber(item.id)}</span>
							<span class="devlog-issue-dot">·</span>
							<span class="devlog-issue-type-label devlog-issue-type--{item.type ?? 'other'}">{typeLabel(item.type)}</span>
							<span class="devlog-issue-dot">·</span>
							<span class="devlog-issue-priority-label">{priorityEmoji(item.priority)} {item.priority ?? 'unset'}</span>
							{#if editingIssueId === item.id}
								<span class="devlog-issue-dot">·</span>
								<span class="devlog-issue-tab-edit-group">
									<input type="text" class="devlog-issue-tab-input" placeholder="Tab" bind:value={editTab} />
									<button type="button" class="devlog-issue-tab-save" onclick={saveIssueLink}>Save</button>
									<button type="button" class="devlog-issue-tab-cancel" onclick={cancelEditingIssue}>Cancel</button>
								</span>
							{:else if item.tab}
								<span class="devlog-issue-dot">·</span>
								<span class="devlog-issue-tab-group">
									<span class="devlog-issue-tab">{item.tab}</span>
									<button type="button" class="devlog-issue-tab-edit" title="Edit tab" onclick={() => startEditingIssue(item)}>✎</button>
								</span>
							{:else}
								<span class="devlog-issue-dot">·</span>
								<button type="button" class="devlog-issue-tab-add" title="Add tab link" onclick={() => startEditingIssue(item)}>+ add link</button>
							{/if}
							<span class="devlog-issue-dot">·</span>
							<span class="devlog-issue-date">{formatDate(item.createdAt)}</span>
						</div>
						{#if isResolved(item)}
						<p class="devlog-issue-note">{(item.fixedNote || item.resolvedNote) && (item.fixedNote || item.resolvedNote) !== 'Resolved' ? (item.fixedNote || item.resolvedNote) : '✓ Fixed'}</p>
						{/if}
					</div>
					{#if isResolved(item)}
				<label class="devlog-issue-verify-label" title={item.verifiedResolved ? 'Click to un-verify' : 'Check to verify fix'}>
					<input
						type="checkbox"
						class="devlog-issue-verify-cb"
						checked={item.verifiedResolved ?? false}
						onchange={() => toggleVerifyIssue(item)}
						aria-label="Mark as verified"
					/>
					<span class="devlog-issue-verify-text">{item.verifiedResolved ? 'Done ✓' : 'Done?'}</span>
				</label>
				{:else}
				<button type="button" class="devlog-issue-action-btn" onclick={() => markAsFixed(item)}>
					Mark fixed
				</button>
				{/if}
				</div>
			{/each}
		</div>
	{:else if activeTab === 'changelog'}
		<!-- apug: search + section filter so the user can find a specific
		     change (or skim "what was Fixed last week") without
		     scrolling the entire history. -->
		<div class="devlog-changelog-controls">
			<input
				type="search"
				class="devlog-issue-search"
				placeholder="Search text or date (e.g. Apr 27, 2026-04, today)…"
				bind:value={changelogSearch}
				aria-label="Search changelog"
			/>
			<div class="devlog-changelog-sections" role="tablist" aria-label="Section filter">
				<button type="button" class="devlog-filter" class:devlog-filter--active={changelogSection === 'all'} onclick={() => (changelogSection = 'all')}>All</button>
				<button type="button" class="devlog-filter" class:devlog-filter--active={changelogSection === 'fixed'} onclick={() => (changelogSection = 'fixed')}>Fixed</button>
				<button type="button" class="devlog-filter" class:devlog-filter--active={changelogSection === 'changed'} onclick={() => (changelogSection = 'changed')}>Changed</button>
				<button type="button" class="devlog-filter" class:devlog-filter--active={changelogSection === 'added'} onclick={() => (changelogSection = 'added')}>Added</button>
				<button type="button" class="devlog-filter" class:devlog-filter--active={changelogSection === 'removed'} onclick={() => (changelogSection = 'removed')}>Removed</button>
			</div>
			{#if changelogResultCount}
				<span class="devlog-issue-search-count">
					{changelogResultCount.match} of {changelogResultCount.total} version{changelogResultCount.total === 1 ? '' : 's'}
				</span>
			{/if}
		</div>
		{#if !displayHtml || displayHtml.includes('no matches')}
			<p class="devlog-empty">No changelog entries match this filter.</p>
		{:else}
			<div class="devlog-content">
				{@html displayHtml}
			</div>
		{/if}
	{:else if !displayHtml}
		<p class="devlog-empty">No entries yet.</p>
	{:else}
		<div class="devlog-content">
			{@html displayHtml}
		</div>
		{#if activeTab === 'learnings'}
		<div class="devlog-learnings-reminder">
			<p class="devlog-reminder-title">💡 Agent Memory Refresh</p>
			<p class="devlog-reminder-text">After reviewing these learnings, remember to update your stored memory facts using the <code>store_memory</code> tool. This helps future agents learn from your work and avoid repeating the same patterns.</p>
		</div>
		{/if}
	{/if}
</div>
