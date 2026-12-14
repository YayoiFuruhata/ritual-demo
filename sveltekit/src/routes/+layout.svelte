<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import { appState, uiState, loadState, saveState, clearStorageAndReload } from '$lib/stores';
	import { ensureBirthdayGoals } from '$lib/features/birthday-goals';
	import FeedbackWidget from '$lib/components/FeedbackWidget.svelte';
	import { CAREER_ENABLED } from '$lib/utils/feature-flags';

	let { children } = $props();

	// Used to trigger UI and logic for app auto-reload after schema or state changes
let rebuilding = $state(false);
	let rebuildMsg = $state('');
	let themeMode = $state<'auto' | 'light' | 'dark'>('auto');
	let settingsOpen = $state(false);
	let importWarnings = $state<string[]>([]);
	let importSchemaWarnings = $state<string[]>([]);
	let pendingImportData = $state<any>(null);

	// Known fields per entity — detect unrecognized keys from older app versions
	const KNOWN_PERSON_FIELDS = new Set(['id','name','relCat','email','birthday','anniversary','firstMet','lastSeen','lastContacted','metThrough','tags','likes','activities','dislikes','giftIdeas','giftIdeasGenerated','mbti','birthdayYearUnknown','seeGoal','contactGoal','letters','relation','color','occupation','company','hometown','city','college','relStatus','partnerId','partnerName','birthOrder','siblings']);
	const KNOWN_HABIT_FIELDS = new Set(['id','name','category','color','freq','days','timesPerWeek','timesPerMonth','timeOfDay','type','quickCheckin','archived']);
	const KNOWN_GOAL_FIELDS = new Set(['id','name','deadline','category','color','done','subtasks','peopleTagged','importantDateKey','title','catId','personIds','desc','created','completedAt']);
	const KNOWN_SOCIAL_SESSION_FIELDS = new Set(['sessionId','people','type','rating','note','place','category','isGroup','sharedRating','perRatings','personId','groupName','placeCategory']);
	const KNOWN_MOOD_ENTRY_FIELDS = new Set(['overall','cats','sleep','sleepBed','sleepWake','sleepLocation','sharedBed','note','people','morningSaved','eveningSaved','morning','evening','energy','outside','walked','wentOutside','walkedOutside']);

	// Checks imported data for unknown fields to warn about schema drift or legacy data
function detectSchemaWarnings(data: any): string[] {
		const schema: Array<{label: string; friendlyLabel: string; arr: any; knownFields: Set<string>}> = [
			{ label: 'people', friendlyLabel: 'People', arr: data.people, knownFields: KNOWN_PERSON_FIELDS },
			{ label: 'habits', friendlyLabel: 'Habits', arr: data.habits, knownFields: KNOWN_HABIT_FIELDS },
			{ label: 'goals', friendlyLabel: 'Goals', arr: data.goals, knownFields: KNOWN_GOAL_FIELDS },
		];
		const warnings: string[] = [];
		for (const { friendlyLabel, arr, knownFields } of schema) {
			if (!Array.isArray(arr)) continue;
			const unknownFields = new Set<string>();
			for (const item of arr) {
				if (item && typeof item === 'object') {
					for (const k of Object.keys(item)) {
						if (!knownFields.has(k)) unknownFields.add(k);
					}
				}
			}
			if (unknownFields.size > 0) {
				warnings.push(`${friendlyLabel}: skipping ${[...unknownFields].join(', ')}`);
			}
		}
		// Check social sessions
		if (data.social && typeof data.social === 'object' && !Array.isArray(data.social)) {
			const unknownSocial = new Set<string>();
			for (const sessions of Object.values(data.social) as any[]) {
				if (!Array.isArray(sessions)) continue;
				for (const s of sessions) {
					if (s && typeof s === 'object') {
						for (const k of Object.keys(s)) {
							if (!KNOWN_SOCIAL_SESSION_FIELDS.has(k)) unknownSocial.add(k);
						}
					}
				}
			}
			if (unknownSocial.size > 0) {
				warnings.push(`Social logs: skipping ${[...unknownSocial].join(', ')}`);
			}
		}
		// Check mood entries
		if (data.mood && typeof data.mood === 'object' && !Array.isArray(data.mood)) {
			const unknownMood = new Set<string>();
			for (const entry of Object.values(data.mood) as any[]) {
				if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
					for (const k of Object.keys(entry)) {
						if (!KNOWN_MOOD_ENTRY_FIELDS.has(k)) unknownMood.add(k);
					}
				}
			}
			if (unknownMood.size > 0) {
				warnings.push(`Mood check-ins: skipping ${[...unknownMood].join(', ')}`);
			}
		}
		return warnings;
	}
	let wkApiKey = $state('');

	function loadWkKey() {
		try {
			// Load from localStorage first; fall back to build-time env var (VITE_WANIKANI_API_KEY in .env)
			const stored = localStorage.getItem('ritual_wanikani_key');
			if (stored) {
				wkApiKey = stored;
			} else {
				const envKey = import.meta.env.VITE_WANIKANI_API_KEY;
				if (envKey) {
					wkApiKey = envKey;
					localStorage.setItem('ritual_wanikani_key', envKey);
				}
			}
		} catch { /* */ }
	}
	function saveWkKey() {
		try {
			if (wkApiKey.trim()) localStorage.setItem('ritual_wanikani_key', wkApiKey.trim());
			else localStorage.removeItem('ritual_wanikani_key');
		} catch { /* */ }
	}

	function setTheme(mode: 'auto' | 'light' | 'dark') {
		themeMode = mode;
		applyTheme(mode);
		localStorage.setItem('ritual_theme', mode);
	}

	function applyTheme(mode: 'auto' | 'light' | 'dark') {
		const html = document.documentElement;
		if (mode === 'auto') {
			delete html.dataset.theme;
		} else {
			html.dataset.theme = mode;
		}
	}

	function themeIcon(mode: 'auto' | 'light' | 'dark'): string {
		if (mode === 'light') return '☀️';
		if (mode === 'dark') return '🌙';
		return '🔄';
	}

	function themeLabel(mode: 'auto' | 'light' | 'dark'): string {
		if (mode === 'light') return 'Light';
		if (mode === 'dark') return 'Dark';
		return 'Auto';
	}

	async function handleReload() {
		saveState(appState, uiState);

		// If news-server is running, trigger a rebuild first
		try {
			const res = await fetch('http://localhost:4000/api/rebuild', { method: 'POST' });
			const data = await res.json();
			if (data.ok) {
				rebuilding = true;
				rebuildMsg = 'Building…';
				// Poll until done
				while (true) {
					await new Promise((r) => setTimeout(r, 1200));
					const s = await fetch('http://localhost:4000/api/rebuild/status').then((r) => r.json());
					if (s.status === 'done') { rebuildMsg = '✓ Done — reloading'; break; }
					if (s.status === 'error') { rebuildMsg = '✗ Build failed — reloading anyway'; break; }
				}
				await new Promise((r) => setTimeout(r, 600));
				// Hard navigate with cache-bust so the browser always fetches the
				// freshly-built index.html and new asset hashes (not a cached copy).
				window.location.href = window.location.origin + window.location.pathname + '?_r=' + Date.now();
				return;
			}
		} catch {
			// news-server not running — just do a plain reload
		}
		location.reload();
	}

	const TABS = [
		{ id: 'summary', label: 'Summary', href: '/summary', glyph: '◐' },
		{ id: 'habits', label: 'Habits', href: '/habits', glyph: '◇' },
		{ id: 'goals', label: 'Goals', href: '/goals', glyph: '◯' },
		{ id: 'mood', label: 'Mood', href: '/mood', glyph: '◍' },
		{ id: 'social', label: 'People', href: '/social', glyph: '◉' },
		{ id: 'journal', label: 'Journal', href: '/journal', glyph: '▤' },
		{ id: 'insights', label: 'Insights', href: '/insights', glyph: '◈' },
		...(CAREER_ENABLED ? [{ id: 'career', label: 'Career', href: '/career', glyph: '◆' }] : []),
		{ id: 'skills', label: 'Skills focus', href: '/skills', glyph: '◧' },
		{ id: 'categories', label: 'Categories', href: '/categories', glyph: '◫' }
	];

	const activeTab = $derived(
		TABS.find((t) => $page.url.pathname.startsWith(t.href))?.id ?? 'summary'
	);

	let currentDate = $state('');
	let loadedAt = $state('');
	let backupOverdue = $state(false);

	function checkBackupOverdue() {
		const ts = localStorage.getItem('ritual_last_backup');
		if (!ts) {
			// Only warn if there's actually data to back up
			const raw = localStorage.getItem('ritual_v5');
			backupOverdue = !!raw && raw.length > 100;
		} else {
			backupOverdue = Date.now() - Number(ts) > 7 * 24 * 60 * 60 * 1000;
		}
	}

	// Goals due-soon badge count
	function calcGoalsDueSoon(): number {
		let count = 0;
		for (const g of appState.goals ?? []) {
			if (g.done) continue;
			if (!g.deadline) continue;
			const diff = Math.ceil(
				(new Date(g.deadline).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
			);
			if (diff >= 0 && diff <= 7) count++;
		}
		return count;
	}
	const goalsDueSoon = $derived(calcGoalsDueSoon());

	function updateDate() {
		const now = new Date();
		currentDate = now.toLocaleDateString('en-US', {
			weekday: 'short',
			month: 'short',
			day: 'numeric'
		});
		const timeStr = now.toLocaleTimeString('en-US', {
			hour: 'numeric',
			minute: '2-digit'
		});
		const raw = localStorage.getItem('ritual_v5');
		const kb = raw ? Math.round(raw.length / 1024) : 0;
		loadedAt = kb > 0 ? `Loaded ${timeStr} — ~${kb} KB` : `Loaded ${timeStr}`;
	}

	function exportBackup() {
		const data = JSON.stringify(appState, null, 2);
		const blob = new Blob([data], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = `ritual-backup-${new Date().toISOString().slice(0, 10)}.json`;
		a.click();
		URL.revokeObjectURL(url);
		localStorage.setItem('ritual_last_backup', String(Date.now()));
		backupOverdue = false;
	}

	function importBackup() {
		const input = document.getElementById('ritual-backup-import') as HTMLInputElement;
		input?.click();
	}

	function handleImportFile(e: Event) {
		const file = (e.target as HTMLInputElement).files?.[0];
		if (!file) return;
		const reader = new FileReader();
		reader.onload = () => {
			try {
				const data = JSON.parse(reader.result as string);
				// Compare data sizes to warn about potential data loss
				const warnings: string[] = [];
				const current = appState;
				const countArr = (arr: any) => (Array.isArray(arr) ? arr.length : 0);
				const countDateDict = (dict: any) => {
					if (!dict || typeof dict !== 'object' || Array.isArray(dict)) return 0;
					return Object.values(dict).reduce((acc: number, v: any) => acc + (Array.isArray(v) ? v.length : 0), 0) as number;
				};
				const curPeople = countArr(current.people);
				const newPeople = countArr(data.people);
				if (curPeople > 0 && newPeople < curPeople) warnings.push(`People: ${curPeople} → ${newPeople} (losing ${curPeople - newPeople})`);
				const curGoals = countArr(current.goals);
				const newGoals = countArr(data.goals);
				if (curGoals > 0 && newGoals < curGoals) warnings.push(`Goals: ${curGoals} → ${newGoals} (losing ${curGoals - newGoals})`);
				const curSessions = countDateDict(current.social);
				const newSessions = countDateDict(data.social);
				if (curSessions > 0 && newSessions < curSessions) warnings.push(`Social logs: ${curSessions} → ${newSessions} (losing ${curSessions - newSessions})`);
				const curMoodEntries = countDateDict(current.mood);
				const newMoodEntries = countDateDict(data.mood);
				if (curMoodEntries > 0 && newMoodEntries < curMoodEntries) warnings.push(`Mood entries: ${curMoodEntries} → ${newMoodEntries} (losing ${curMoodEntries - newMoodEntries})`);
				const curHabits = countArr(current.habits);
				const newHabits = countArr(data.habits);
				if (curHabits > 0 && newHabits < curHabits) warnings.push(`Habits: ${curHabits} → ${newHabits} (losing ${curHabits - newHabits})`);
				const schemaWarnings = detectSchemaWarnings(data);
				if (warnings.length || schemaWarnings.length) {
					pendingImportData = data;
					importWarnings = warnings;
					importSchemaWarnings = schemaWarnings;
					(e.target as HTMLInputElement).value = '';
					return;
				}
				Object.assign(appState, data);
				saveState(appState, uiState);
				location.reload();
			} catch {
				alert('Invalid backup file.');
			}
		};
		reader.readAsText(file);
	}

	function clearData() {
		if (confirm('This will permanently delete ALL Ritual data in this browser. Export a backup first if needed.\n\nAre you sure?')) {
			clearStorageAndReload();
		}
	}

	function confirmImport() {
		if (!pendingImportData) return;
		Object.assign(appState, pendingImportData);
		saveState(appState, uiState);
		pendingImportData = null;
		importWarnings = [];
		importSchemaWarnings = [];
		location.reload();
	}

	function cancelImport() {
		pendingImportData = null;
		importWarnings = [];
		importSchemaWarnings = [];
	}

	onMount(() => {
		loadState(appState, uiState);
		updateDate();
		loadWkKey();

		const savedTheme = localStorage.getItem('ritual_theme') as 'auto' | 'light' | 'dark' | null;
		if (savedTheme && ['auto', 'light', 'dark'].includes(savedTheme)) {
			themeMode = savedTheme;
			applyTheme(themeMode);
		}
		checkBackupOverdue();

		// Dynamically track header height so sticky elements (sidebar, soc-history-subtabs, etc.)
		// always clear the header — accounts for backup banner appearing/disappearing.
		const headerEl = document.querySelector('.app-header') as HTMLElement | null;
		let headerObserver: ResizeObserver | null = null;
		function updateHeaderHeight() {
			if (!headerEl) return;
			const h = headerEl.getBoundingClientRect().height;
			// top offset (var(--space-3) = 12px) + height + 8px breathing room
			const stickyTop = Math.ceil(12 + h + 8);
			document.documentElement.style.setProperty('--shell-sidebar-sticky-top', `${stickyTop}px`);
			document.documentElement.style.setProperty('--shell-sidebar-height-vh-subtract', `${stickyTop + 12}px`);
		}
		if (headerEl && typeof ResizeObserver !== 'undefined') {
			headerObserver = new ResizeObserver(updateHeaderHeight);
			headerObserver.observe(headerEl);
			updateHeaderHeight();
		}

		// Auto-generate birthday goals for people with upcoming birthdays
		const bdResult = ensureBirthdayGoals(
			appState.goals as any[],
			appState.people as any[],
			(appState as any).importantDateGoalCreated ?? {},
			new Date()
		);
		if (bdResult.goals.length !== (appState.goals as any[]).length) {
			appState.goals = bdResult.goals as typeof appState.goals;
			(appState as any).importantDateGoalCreated = bdResult.importantDateGoalCreated;
		}

		let saveTimer: ReturnType<typeof setTimeout>;
		const cleanup = $effect.root(() => {
			$effect(() => {
				JSON.stringify(appState);
				clearTimeout(saveTimer);
				saveTimer = setTimeout(() => saveState(appState, uiState), 400);
			});
			return () => {
				clearTimeout(saveTimer);
			};
		});

		// Auto-reload on new build (pujd)
		let buildHash: string | null = null;
		const reloadCheck = setInterval(async () => {
			try {
				const resp = await fetch('/api/build-hash');
				if (!resp.ok) return;
				const data = await resp.json();
				if (data.hash === 'none') return;
				if (buildHash === null) { buildHash = data.hash; return; }
				if (data.hash !== buildHash) {
					buildHash = data.hash;
					console.log('[auto-reload] New build detected, reloading…');
					window.location.reload();
				}
			} catch { /* server may be down */ }
		}, 5000);

		return () => {
			clearTimeout(saveTimer);
			cleanup();
			headerObserver?.disconnect();
			clearInterval(reloadCheck);
		};
	});
</script>

<svelte:head>
	<title>Ritual</title>
</svelte:head>

<div class="app" class:app--insights={activeTab === 'insights'}>
	<header class="app-header">
		<div class="topbar">
			<div class="topbar-brand">
				<span class="logo">Ritual</span>
				<span class="topbar-tag">Daily clarity for habits, goals, and people</span>
			</div>
			<div class="topbar-right">
				<div class="topbar-meta">
					<span class="topbar-meta-primary">{currentDate}</span>
					<span class="topbar-meta-secondary">{loadedAt}</span>
				</div>
				<button
					type="button"
					onclick={handleReload}
					class="btns btns-compact topbar-reload-btn"
					class:topbar-reload-building={rebuilding}
					disabled={rebuilding}
					title={rebuilding ? rebuildMsg : 'Build & reload the app'}
					aria-label="Build and reload page"
				>
					{#if rebuilding}
						⏳ {rebuildMsg}
					{:else}
						&#8635; Reload
					{/if}
				</button>
				<div class="topbar-settings-wrap">
				<button
					type="button"
					onclick={() => settingsOpen = !settingsOpen}
					class="btns btns-compact topbar-settings-btn"
					title="Settings"
					aria-label="Open settings"
					aria-expanded={settingsOpen}
				>
					⚙️
				</button>
				{#if settingsOpen}
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div class="topbar-settings-scrim" onclick={() => settingsOpen = false} onkeydown={(e) => { if (e.key === 'Escape') settingsOpen = false; }} role="presentation"></div>
				<div class="topbar-settings-dropdown" role="menu">
					<div class="topbar-settings-section-label">Theme</div>
					<div class="topbar-settings-theme-row">
						{#each [['auto', '🔄', 'Auto'], ['light', '☀️', 'Light'], ['dark', '🌙', 'Dark']] as [val, icon, label] (val)}
						<button
							type="button"
							class="topbar-settings-theme-opt"
							class:topbar-settings-theme-opt--active={themeMode === val}
							onclick={() => setTheme(val as 'auto' | 'light' | 'dark')}
						>{icon} {label}</button>
						{/each}
					</div>
					<div class="topbar-settings-section-label" style="margin-top: 12px;">WaniKani</div>
					<div class="topbar-settings-wk-row">
						<input
							type="password"
							class="topbar-settings-wk-input"
							placeholder="API key"
							bind:value={wkApiKey}
							onblur={saveWkKey}
							onkeydown={(e) => { if (e.key === 'Enter') saveWkKey(); }}
						/>
						{#if wkApiKey.trim()}
							<span class="topbar-settings-wk-ok">✓</span>
						{/if}
					</div>
				</div>
				{/if}
			</div>
			</div>
		</div>
		{#if backupOverdue}
		<div class="backup-warning-bar">
			<span>⚠ Back up your data — "Clear site data" in browser DevTools will erase everything.</span>
			<button type="button" class="btns btns-compact" onclick={exportBackup}>Export backup now</button>
			<button type="button" class="backup-warning-dismiss" onclick={() => { localStorage.setItem('ritual_last_backup', String(Date.now())); backupOverdue = false; }} aria-label="Dismiss">✕</button>
		</div>
		{/if}
		<details class="topbar-data-disclosure">
			<summary class="topbar-data-disclosure-summary">Your data and backups</summary>
			<div class="topbar-data-disclosure-body">
				<div
					class="topbar-data-disclosure-actions"
					role="group"
					aria-label="Backup and browser data"
				>
					<button
						type="button"
						onclick={exportBackup}
						class="btns btns-compact"
						title="Download all Ritual data as JSON (stored only on this device until you export)"
					>
						Export backup
					</button>
					<button
						type="button"
						onclick={importBackup}
						class="btns btns-compact"
						title="Replace current data from a JSON backup file"
					>
						Import backup
					</button>
					<button type="button" onclick={clearData} class="btns btns-compact">
						Clear data
					</button>
					<input
						type="file"
						id="ritual-backup-import"
						accept="application/json,.json"
						style="display: none"
						tabindex="-1"
						aria-hidden="true"
						onchange={handleImportFile}
					/>
				</div>
				<p class="topbar-data-disclosure-lead">
					Ritual stores habits, goals, people, mood, career notes, and more in this browser
					only. Nothing is uploaded to Ritual servers. Export creates a JSON file you control;
					keep it private.
				</p>
				<ul class="topbar-data-disclosure-list">
					<li>
						<strong>Import backup</strong> replaces everything in this browser with the file.
						There is no merge. Export first if you need a copy of what you have now.
					</li>
					<li>
						<strong>Invalid file:</strong> If import fails, the file is not a valid Ritual
						backup JSON.
					</li>
					<li>
						<strong>History:</strong> Mood, social, and journal history stay until you delete
						items, clear data, or import a backup.
					</li>
					<li>
						<strong>Multiple tabs:</strong> The last save wins. Avoid editing Ritual in two tabs
						at once.
					</li>
				</ul>
			</div>
		</details>
	</header>

	<div class="layout">
		<nav class="sidebar" id="sidebar" aria-label="Main navigation">
			<div class="sidebar-section-label">Browse</div>
			{#each TABS as tab (tab.id)}
				<a
					href={tab.href}
					class="nb"
					class:on={activeTab === tab.id}
					aria-current={activeTab === tab.id ? 'page' : undefined}
				>
					{#if tab.glyph}<span class="nav-glyph">{tab.glyph}</span>{/if}
					{tab.label}
					{#if tab.id === 'goals' && goalsDueSoon > 0}
						<span class="nav-badge-warn">{goalsDueSoon}</span>
					{/if}
					{#if tab.id === 'career'}
						<span class="career-badge" data-testid="career-badge">0</span>
					{/if}
				</a>
			{/each}
			<div class="sidebar-spacer"></div>
			<div class="sidebar-section-label">Create</div>
			<a href="/habits?edit=new" class="nb nb-quick">+ New habit</a>
			<a href="/goals/new" class="nb nb-quick">+ New goal</a>
			<a href="/social?new_person=1" class="nb nb-quick">+ New person</a>
			<div class="sidebar-spacer"></div>
			<div class="sidebar-section-label">Info</div>
			<a href="/changelog" class="nb nb-quick nb-quick--info" class:on={$page.url.pathname === '/changelog'}>📋 Dev log</a>
		</nav>
		<main class="content" id="content">
			{@render children()}
		</main>
	</div>
</div>
<FeedbackWidget />

{#if importWarnings.length > 0 || importSchemaWarnings.length > 0}
<div class="import-warn-scrim" role="presentation">
	<div class="import-warn-modal" role="alertdialog" aria-modal="true" aria-labelledby="import-warn-title">
		<div class="import-warn-header">
			<span class="import-warn-icon">⚠️</span>
			<h3 id="import-warn-title" class="import-warn-title">{importWarnings.length > 0 ? 'Data Loss Warning' : 'Compatibility Notice'}</h3>
		</div>
		{#if importWarnings.length > 0}
		<p class="import-warn-desc">This backup has <strong>less data</strong> than your current app. Importing will replace all current data.</p>
		<div class="import-warn-list">
			{#each importWarnings as w}
			<div class="import-warn-row">
				<span class="import-warn-row-icon">📉</span>
				<span>{w}</span>
			</div>
			{/each}
		</div>
		{/if}
		{#if importSchemaWarnings.length > 0}
		<p class="import-warn-desc import-warn-desc--schema">This backup is from an <strong>older version</strong> of the app. Unused fields will be skipped — your data is safe.</p>
		<div class="import-warn-details">
			{#each importSchemaWarnings as w}
			<div class="import-warn-row">
				<span class="import-warn-row-icon">⏭️</span>
				<span>{w}</span>
			</div>
			{/each}
		</div>
		{/if}
		<div class="import-warn-actions">
			<button type="button" class="btns import-warn-cancel" onclick={cancelImport}>Cancel</button>
			<button type="button" class="btnp import-warn-confirm" onclick={confirmImport}>Import anyway</button>
		</div>
	</div>
</div>
{/if}
