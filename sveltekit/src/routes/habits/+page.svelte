<script lang="ts">
	import { tick } from 'svelte';
	import { page } from '$app/stores';
	import { goto } from '$app/navigation';
	import { appState, uiState } from '$lib/stores';
	import type { Habit, Category } from '$lib/types/domain';
	import Card from '$lib/components/ui/Card.svelte';
	import PageTitle from '$lib/components/ui/PageTitle.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import IconButton from '$lib/components/ui/IconButton.svelte';
	import Checkbox from '$lib/components/ui/Checkbox.svelte';
	import Chip from '$lib/components/ui/Chip.svelte';
	import Donut from '$lib/components/ui/Donut.svelte';
	import Stat from '$lib/components/ui/Stat.svelte';
	import Sparkline from '$lib/components/ui/Sparkline.svelte';
	import Tabs from '$lib/components/ui/Tabs.svelte';
	import Switch from '$lib/components/ui/Switch.svelte';
	import Modal from '$lib/components/ui/Modal.svelte';
	import Select from '$lib/components/ui/Select.svelte';

	const HABITS_VIEW_TABS = [
		{ id: 'today', label: 'Today' },
		{ id: 'all', label: 'All' },
		{ id: 'progress', label: 'Progress' }
	] as const;

	const ALL_SUBTAB_ITEMS = [
		{ id: 'list', label: 'Habits' },
		{ id: 'log', label: 'Log' }
	] as const;

	// ─── Constants ───────────────────────────────────────────────────────────────

	// h = badge text color (must meet WCAG AA 4.5:1 against l background)
	const COLORS_LIGHT = [
		{ h: '#3A5B0F', l: '#EAF3DE' },
		{ h: '#0D6B4D', l: '#E1F5EE' },
		{ h: '#1254A2', l: '#E6F1FB' },
		{ h: '#3D34A8', l: '#EEEDFE' },
		{ h: '#8B2350', l: '#FBEAF0' },
		{ h: '#8B2D0C', l: '#FAECE7' },
		{ h: '#7A4908', l: '#FAEEDA' }
	];
	const COLORS_DARK = [
		{ h: '#b5d89a', l: '#1e2a14' },
		{ h: '#6fd4ab', l: '#0e2a1e' },
		{ h: '#6dadee', l: '#0e2240' },
		{ h: '#a9a3f0', l: '#1c1a3a' },
		{ h: '#e88aaa', l: '#3a1424' },
		{ h: '#e8845e', l: '#3a1a0e' },
		{ h: '#d4a44a', l: '#302008' }
	];
	let isDark = $state(typeof window !== 'undefined' && (window.matchMedia('(prefers-color-scheme: dark)').matches || document.documentElement.getAttribute('data-theme') === 'dark'));
	if (typeof window !== 'undefined') {
		const mq = window.matchMedia('(prefers-color-scheme: dark)');
		const checkDark = () => {
			const theme = document.documentElement.getAttribute('data-theme');
			isDark = theme ? theme === 'dark' : mq.matches;
		};
		mq.addEventListener('change', checkDark);
		new MutationObserver(checkDark).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
	}
	// Dynamically selects color palette based on current theme (light/dark)
const COLORS = $derived(isDark ? COLORS_DARK : COLORS_LIGHT);

	const CATCOLS = [
		'#639922',
		'#1D9E75',
		'#378ADD',
		'#7F77DD',
		'#D4537E',
		'#D85A30',
		'#BA7517'
	] as const;

	const FREQS = [
		{ id: 'daily', lb: 'Daily' },
		{ id: 'weekdays', lb: 'Weekdays' },
		{ id: 'weekends', lb: 'Weekends' },
		{ id: 'custom', lb: 'Custom' },
		{ id: 'weekly', lb: 'Weekly' },
		{ id: 'monthly', lb: 'Monthly' }
	] as const;

	const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

	type FreqId = (typeof FREQS)[number]['id'];

	// ─── Date helpers ────────────────────────────────────────────────────────────

	function pad(n: number): string {
		return String(n).padStart(2, '0');
	}

	function dk(d: Date): string {
		return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
	}

	function today(): string {
		return dk(new Date());
	}

	function parseDate(iso: string): Date {
		const [y, m, d] = iso.split('-').map(Number);
		return new Date(y ?? 2000, (m ?? 1) - 1, d ?? 1, 12, 0, 0, 0);
	}

	function dateLabel(d: Date): string {
		const dns = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
		const mns = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
		const diff = Math.round(
			(new Date(dk(d) + 'T12:00').getTime() - new Date(today() + 'T12:00').getTime()) / 864e5
		);
		if (diff === 0) return 'Today';
		if (diff === -1) return 'Yesterday';
		if (diff === 1) return 'Tomorrow';
		return (dns[d.getDay()] ?? 'Day') + ', ' + (mns[d.getMonth()] ?? 'Month') + ' ' + d.getDate();
	}

	// ─── Habit scheduling ────────────────────────────────────────────────────────

	function isScheduled(h: Habit, date: Date): boolean {
		const d = date.getDay();
		const freq = h.freq as FreqId;
		if (!freq || freq === 'daily') return true;
		if (freq === 'weekdays') return d >= 1 && d <= 5;
		if (freq === 'weekends') return d === 0 || d === 6;
		if (freq === 'custom') return (h.days || []).indexOf(d) >= 0;
		if (freq === 'weekly') return true; // X times/week — show every day
		if (freq === 'monthly') return true; // X times/month — show every day
		return true; // unknown freq → show daily by default
	}

	// ─── Logs helper (runtime shape: Record<dateKey, Record<habitId, boolean|'kept'|'broke'>>) ───

	type LogEntry = boolean | 'kept' | 'broke';
	type LogsByDate = Record<string, Record<string, LogEntry>>;

	function getLogs(): LogsByDate {
		return appState.logs as unknown as LogsByDate;
	}

	function getLogEntry(dateKey: string, habitId: string): LogEntry | undefined {
		const logs = getLogs();
		const dayLogs = logs[dateKey];
		return dayLogs ? dayLogs[habitId] : undefined;
	}

	function setLogEntry(dateKey: string, habitId: string, value: LogEntry | undefined): void {
		const logs = getLogs();
		if (!logs[dateKey]) {
			logs[dateKey] = {};
		}
		const dayLogs = logs[dateKey];
		if (dayLogs) {
			if (value === undefined) {
				delete dayLogs[habitId];
			} else {
				dayLogs[habitId] = value;
			}
		}
		// Force reactivity
		appState.logs = { ...logs } as unknown as typeof appState.logs;
	}

	// ─── Streak calculation ──────────────────────────────────────────────────────

	function streak(h: Habit): number {
		let s = 0;
		const d = new Date();
		d.setHours(0, 0, 0, 0);
		for (let i = 0; i < 365; i++) {
			const k = dk(d);
			if (isScheduled(h, d)) {
				const e = getLogEntry(k, h.id);
				if (h.type === 'break') {
					if (e === 'kept') s++;
					else if (k !== today()) break;
				} else {
					if (e) s++;
					else if (k !== today()) break;
				}
			}
			d.setDate(d.getDate() - 1);
		}
		return s;
	}

	// Returns completion points for sparklines (last N scheduled snapshots).
	function habitSparkValues(h: Habit, maxDays = 14): number[] {
		const pts: number[] = [];
		const now = new Date();
		for (let i = maxDays - 1; i >= 0; i--) {
			const d = new Date(now);
			d.setDate(d.getDate() - i);
			d.setHours(0, 0, 0, 0);
			if (!isScheduled(h, d)) continue;
			const k = dk(d);
			const e = getLogEntry(k, h.id);
			if (h.type === 'break') {
				pts.push(e === 'broke' ? 0 : 1);
			} else {
				pts.push(e ? 1 : 0);
			}
		}
		if (pts.length < 2) return [0, 0];
		return pts;
	}

	function sparklinePoints(data: number[]): string {
		const w = 80;
		const h = 28;
		const pad = 4;
		if (data.length < 2) {
			return `${pad},${pad + (h - pad * 2) / 2} ${w - pad},${pad + (h - pad * 2) / 2}`;
		}
		return data
			.map((v, i) => {
				const x = pad + (i / (data.length - 1)) * (w - pad * 2);
				const y = pad + (1 - v) * (h - pad * 2);
				return `${x},${y}`;
			})
			.join(' ');
	}

	function longestStreakInCalendarYear(h: Habit): number {
		const y = new Date().getFullYear();
		let best = 0;
		let run = 0;
		const start = new Date(y, 0, 1, 12, 0, 0);
		const end = new Date();
		end.setHours(12, 0, 0, 0);
		const d = new Date(start);
		while (d <= end) {
			if (isScheduled(h, d)) {
				const e = getLogEntry(dk(d), h.id);
				const ok = h.type === 'break' ? e === 'kept' : !!e;
				if (ok) run++;
				else {
					best = Math.max(best, run);
					run = 0;
				}
			}
			d.setDate(d.getDate() + 1);
		}
		return Math.max(best, run);
	}

	function habitThisWeekPct(h: Habit): number {
		const now = new Date();
		const dow = now.getDay();
		const monOffset = dow === 0 ? -6 : 1 - dow;
		const mon = new Date(now);
		mon.setDate(now.getDate() + monOffset);
		mon.setHours(0, 0, 0, 0);
		let done = 0;
		let total = 0;
		for (let i = 0; i < 7; i++) {
			const d = new Date(mon);
			d.setDate(mon.getDate() + i);
			if (!isScheduled(h, d)) continue;
			total++;
			const e = getLogEntry(dk(d), h.id);
			if (h.type === 'break') {
				if (e === 'kept') done++;
			} else if (e) done++;
		}
		return total ? Math.round((done / total) * 100) : 0;
	}

	// ─── Frequency label ─────────────────────────────────────────────────────────

	function freqLbl(h: Habit): string {
		if (h.freq === 'weekly') return `${h.timesPerWeek ?? 1}×/wk`;
		if (h.freq === 'monthly') return `${h.timesPerMonth ?? 2}×/mo`;
		if (h.freq === 'custom' && h.days) {
			return h.days.map((d) => WD[d] ?? '').join(',');
		}
		for (const f of FREQS) {
			if (f.id === h.freq) return f.lb;
		}
		return h.freq;
	}

	// ─── Habit color ─────────────────────────────────────────────────────────────

	function habitColorFor(h: Habit): { h: string; l: string } {
		const cat = h.category ? appState.cats.find((c) => c.id === h.category) : null;
		if (cat?.color) {
			const idx = CATCOLS.indexOf(cat.color as (typeof CATCOLS)[number]);
			if (idx >= 0) return COLORS[idx] ?? COLORS[0]!;
		}
		return COLORS[h.color] ?? COLORS[0]!;
	}

	// ─── View state ──────────────────────────────────────────────────────────────

	const view = $derived($page.url.searchParams.get('view') ?? 'today');
	const habitsViewTab = $derived(view === 'all' || view === 'progress' ? view : 'today');
	const editId = $derived($page.url.searchParams.get('edit'));

	const viewDate = $derived(parseDate(uiState.viewDate || today()));
	const dateKey = $derived(dk(viewDate));
	const isFutureDate = $derived(dateKey > today());

	const habits = $derived(appState.habits.filter((h) => !h.archived));
	const archivedHabits = $derived(
		appState.habits.filter((h) => h.archived).sort((a, b) => a.name.localeCompare(b.name))
	);
	const categories = $derived(appState.cats);

	let archiveConfirmHabitId = $state<string | null>(null);
	let habitArchiveUndo = $state<{
		habitId: string;
		name: string;
		timer: ReturnType<typeof setTimeout> | null;
	} | null>(null);

	const archiveConfirmHabit = $derived(
		archiveConfirmHabitId ? (appState.habits.find((h) => h.id === archiveConfirmHabitId) ?? null) : null
	);

	const scheduledToday = $derived(habits.filter((h) => isScheduled(h, viewDate)));
	const trackerHabitsToday = $derived(scheduledToday.filter((h) => h.type === 'tracker' || h.quickCheckin === true));
	const regularScheduledToday = $derived(scheduledToday.filter((h) => h.type !== 'tracker' && h.quickCheckin !== true));

	// Group by category (excludes trackers — shown in their own section)
	const habitsByCategory = $derived.by(() => {
		const byCat: Record<string, Habit[]> = {};
		for (const h of regularScheduledToday) {
			const cid = h.category || 'none';
			if (!byCat[cid]) byCat[cid] = [];
			byCat[cid]!.push(h);
		}
		return byCat;
	});

	const categoryOrder = $derived([...categories.map((c) => c.id), 'none']);

	// Collapsed categories state
	const collCats = $derived(uiState.collCats);

	// kit §2.2 — frequency filter state removed (FIX-09)

	const todayDoneCount = $derived(
		regularScheduledToday.filter((h) => {
			const e = getLogEntry(dateKey, h.id);
			return h.type === 'break' ? e === 'kept' : !!e;
		}).length
	);

	const todayTotalCount = $derived(regularScheduledToday.length);

	const filteredHabitsToday = $derived(regularScheduledToday);

	// Check-in Streaks display mode (list or heatmap)
	// oiw8: heatmap is the more useful default — it surfaces patterns at a
	// glance instead of forcing the user to scan a list of percentages.
	$effect(() => {
		if (!uiState.checkinStreaksView) {
			uiState.checkinStreaksView = 'heatmap';
		}
	});

	// ─── Habit actions ───────────────────────────────────────────────────────────

	function toggleLog(habitId: string): void {
		const current = getLogEntry(dateKey, habitId);
		setLogEntry(dateKey, habitId, current ? undefined : true);
	}

	function logAvoid(habitId: string, status: 'kept' | 'broke' | ''): void {
		// zsoh: empty string clears any existing log so toggling "slipped"
		// off restores the implicit "kept" default. Otherwise behave as
		// before — toggling the same value clears it.
		if (status === '') {
			setLogEntry(dateKey, habitId, undefined);
			return;
		}
		const current = getLogEntry(dateKey, habitId);
		setLogEntry(dateKey, habitId, current === status ? undefined : status);
	}

	function logAvoidOnDate(dkVal: string, habitId: string, status: 'kept' | 'broke' | ''): void {
		if (status === '') {
			setLogEntry(dkVal, habitId, undefined);
			return;
		}
		const current = getLogEntry(dkVal, habitId);
		setLogEntry(dkVal, habitId, current === status ? undefined : status);
	}

	function toggleLogOnDate(dkVal: string, habitId: string): void {
		const current = getLogEntry(dkVal, habitId);
		setLogEntry(dkVal, habitId, current ? undefined : true);
	}

	function toggleCategory(catId: string): void {
		uiState.collCats = { ...uiState.collCats, [catId]: !uiState.collCats[catId] };
	}

	// ─── Notes ───────────────────────────────────────────────────────────────────
	let openNoteId = $state<string | null>(null);

	function getNotes(): Record<string, string> {
		return (appState as any).notes ?? {};
	}

	function toggleNote(habitId: string): void {
		openNoteId = openNoteId === habitId ? null : habitId;
	}

	function saveNote(habitId: string): void {
		const ta = document.getElementById('nta-' + habitId) as HTMLTextAreaElement | null;
		if (!ta) return;
		const notes = getNotes();
		const nk = dateKey + ':' + habitId;
		if (ta.value.trim()) {
			notes[nk] = ta.value;
		} else {
			delete notes[nk];
		}
		(appState as any).notes = { ...notes };
		openNoteId = null;
	}

	function getNoteText(habitId: string): string {
		const nk = dateKey + ':' + habitId;
		return getNotes()[nk] ?? '';
	}

	function clearHabitArchiveUndo(): void {
		if (habitArchiveUndo?.timer) clearTimeout(habitArchiveUndo.timer);
		habitArchiveUndo = null;
	}

	function showHabitArchiveUndo(habit: Habit): void {
		clearHabitArchiveUndo();
		const timer = setTimeout(() => {
			habitArchiveUndo = null;
		}, 8000);
		habitArchiveUndo = { habitId: habit.id, name: habit.name, timer };
	}

	function requestArchiveHabit(id: string): void {
		archiveConfirmHabitId = id;
	}

	function cancelArchiveHabit(): void {
		archiveConfirmHabitId = null;
	}

	/** Soft-archive: hide from active Habits; habit object and logs stay in appState. */
	function confirmArchiveHabit(): void {
		const id = archiveConfirmHabitId;
		if (!id) return;
		const habit = appState.habits.find((h) => h.id === id);
		if (!habit) {
			archiveConfirmHabitId = null;
			return;
		}
		appState.habits = appState.habits.map((h) => (h.id === id ? { ...h, archived: true } : h));
		archiveConfirmHabitId = null;
		if (editId === id) {
			void goto(`/habits?view=${habitsViewTab}`);
		}
		showHabitArchiveUndo(habit);
	}

	function restoreArchivedHabit(id: string): void {
		if (habitArchiveUndo?.habitId === id) clearHabitArchiveUndo();
		appState.habits = appState.habits.map((h) => (h.id === id ? { ...h, archived: false } : h));
	}

	function undoArchiveHabit(): void {
		if (!habitArchiveUndo) return;
		const { habitId } = habitArchiveUndo;
		clearHabitArchiveUndo();
		restoreArchivedHabit(habitId);
	}

	// ─── Date navigation ─────────────────────────────────────────────────────────

	function prevDay(): void {
		const d = parseDate(uiState.viewDate || today());
		d.setDate(d.getDate() - 1);
		uiState.viewDate = dk(d);
	}

	function nextDay(): void {
		const d = parseDate(uiState.viewDate || today());
		d.setDate(d.getDate() + 1);
		uiState.viewDate = dk(d);
	}

	function goToToday(): void {
		uiState.viewDate = today();
	}

	async function openHeatmapDay(day: Date): Promise<void> {
		const k = dk(day);
		if (k > today()) return;
		uiState.viewDate = k;
		allSubtab = 'log';
		await goto('/habits?view=all');
		await tick();
		requestAnimationFrame(() => {
			document.getElementById(`hab-log-${k}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
		});
	}

	// ─── Form state (for /habits/new or /habits?edit=:id) ────────────────────────

	let formName = $state('');
	let formType = $state<'build' | 'break' | 'tracker'>('build');
	let formFreq = $state<FreqId | ''>('');
	let formDays = $state<number[]>([1, 2, 3, 4, 5]);
	let formTimesPerWeek = $state(2);
	let formTimesPerMonth = $state(3);
	let formCat = $state('');
	let formColor = $state(0);
let formTimeOfDay = $state<{morning: boolean, evening: boolean}>({morning: false, evening: false});
let formQuickCheckin = $state(false);
let formFreqError = $state(false);

	const editingHabit = $derived(editId ? habits.find((h) => h.id === editId) : null);

	// Load edit data when editId changes
	$effect(() => {
		if (editingHabit) {
			formName = editingHabit.name;
			formType = editingHabit.type;
			formFreq = editingHabit.freq as FreqId;
			formDays = [...editingHabit.days];
			formTimesPerWeek = editingHabit.timesPerWeek ?? 2;
			formTimesPerMonth = editingHabit.timesPerMonth ?? 3;
			formCat = editingHabit.category;
			formColor = editingHabit.color;
			formTimeOfDay = {
				morning: !!editingHabit.timeOfDay && (editingHabit.timeOfDay === 'morning' || editingHabit.timeOfDay === 'both'),
				evening: !!editingHabit.timeOfDay && (editingHabit.timeOfDay === 'evening' || editingHabit.timeOfDay === 'both')
			};
			formQuickCheckin = !!editingHabit.quickCheckin;
		} else if (editId === 'new' || editId === null) {
			// Reset form; pre-select type from URL param if given
			formName = '';
			formType = ($page.url.searchParams.get('type') as 'build' | 'break' | 'tracker') || 'build';
			formFreq = '';
			formDays = [1, 2, 3, 4, 5];
			formTimesPerWeek = 2;
			formTimesPerMonth = 3;
			formCat = '';
			formColor = 0;
			formTimeOfDay = { morning: false, evening: false };
			formQuickCheckin = false;
			// yg85: when ?checkin=1 is on the URL (set by the "+Add" pill in the
			// Daily check-ins section + sidebar), pre-fill the form so the new
			// habit is actually a daily quick check-in: build type, daily
			// frequency, and quickCheckin=true. Without this, +Add silently
			// created a regular Build habit.
			if ($page.url.searchParams.get('checkin') === '1') {
				formType = 'build';
				formFreq = 'daily';
				formQuickCheckin = true;
			}
		}
	});

	function toggleDay(dayIdx: number): void {
		if (formDays.includes(dayIdx)) {
			formDays = formDays.filter((d) => d !== dayIdx);
		} else {
			formDays = [...formDays, dayIdx].sort();
		}
	}

	function saveHabit(): void {
		const name = formName.trim();
		if (!name) return;
		if (formType !== 'tracker' && !formFreq) {
			formFreqError = true;
			return;
		}
		formFreqError = false;

		const habitData: Omit<Habit, 'id'> = {
			name,
			type: formType,
			freq: formType === 'tracker' ? 'daily' : ((formFreq || 'daily') as Habit['freq']),
			days: formDays,
			timesPerWeek: formFreq === 'weekly' && formType !== 'tracker' ? Math.max(1, Math.min(7, formTimesPerWeek)) : undefined,
			timesPerMonth: formFreq === 'monthly' && formType !== 'tracker' ? Math.max(1, Math.min(31, formTimesPerMonth)) : undefined,
			category: formCat,
			color: formColor,
			archived: false,
				timeOfDay: formTimeOfDay.morning && formTimeOfDay.evening ? 'both' : formTimeOfDay.morning ? 'morning' : formTimeOfDay.evening ? 'evening' : null,
				quickCheckin: formType !== 'tracker' && formFreq === 'daily' ? formQuickCheckin : undefined
		};

		if (editingHabit) {
			// Update existing
			appState.habits = appState.habits.map((h) =>
				h.id === editingHabit.id ? { ...h, ...habitData } : h
			);
		} else {
			// Create new
			const newHabit: Habit = {
				...habitData,
				id: 'h' + Date.now().toString(36)
			};
			appState.habits = [...appState.habits, newHabit];
		}

		goto('/habits');
	}

	function habitsCloseUrl(): string {
		const viewParam = $page.url.searchParams.get('view');
		if (viewParam === 'all' || viewParam === 'progress') {
			return `/habits?view=${viewParam}`;
		}
		return '/habits';
	}

	function cancelEdit(): void {
		goto(habitsCloseUrl());
	}

	// ─── Progress view data ──────────────────────────────────────────────────────

	const pRange = $derived(uiState.pRange || 'week');

	const progressDays = $derived.by(() => {
		const end = new Date();
		end.setHours(23, 59, 59, 999);
		const start = new Date();
		start.setHours(0, 0, 0, 0);

		if (pRange === 'week') start.setDate(start.getDate() - 6);
		else if (pRange === 'month') start.setDate(start.getDate() - 29);
		else start.setDate(start.getDate() - 364);

		const days: Date[] = [];
		const d = new Date(start);
		while (d <= end) {
			days.push(new Date(d));
			d.setDate(d.getDate() + 1);
		}
		return days;
	});

	const buildHabits = $derived(habits.filter((h) => h.type === 'build'));
	const avoidHabits = $derived(habits.filter((h) => h.type === 'break'));
	const trackerHabitsAll = $derived(habits.filter((h) => h.type === 'tracker'));

	function calcProgressStats(days: Date[]) {
		let bp = 0,
			bd = 0,
			ap = 0,
			ad = 0;

		// zwj1: Quick check-ins are intentionally not real habits — they're
		// lightweight nudges (water, vitamins, etc.) that should not skew the
		// Build/Avoid completion percentages on the Progress view.
		for (const h of buildHabits) {
			if (h.quickCheckin === true) continue;
			for (const day of days) {
				if (isScheduled(h, day)) {
					bp++;
					if (getLogEntry(dk(day), h.id)) bd++;
				}
			}
		}

		for (const h of avoidHabits) {
			if (h.quickCheckin === true) continue;
			for (const day of days) {
				if (isScheduled(h, day)) {
					ap++;
					if (getLogEntry(dk(day), h.id) === 'kept') ad++;
				}
			}
		}

		let best = 0;
		for (const h of habits) {
			if (h.quickCheckin === true) continue;
			const s = streak(h);
			if (s > best) best = s;
		}

		return { bp, bd, ap, ad, best };
	}

	function setRange(r: string): void {
		uiState.pRange = r;
	}

	// Day-of-week completion analysis
	const dowAnalysis = $derived.by(() => {
		const dowMap: { [key: number]: { done: number; total: number } } = {};
		for (let i = 0; i < 7; i++) dowMap[i] = { done: 0, total: 0 };
		for (const day of progressDays) {
			const dow = day.getDay();
			const key = dk(day);
			// zwj1: exclude tracker AND quick check-ins from per-day-of-week stats
			for (const h of habits.filter(h => h.type !== 'tracker' && h.quickCheckin !== true)) {
				if (!isScheduled(h, day)) continue;
				dowMap[dow].total++;
				const e = getLogEntry(key, h.id);
				if (h.type === 'break' ? e === 'kept' : !!e) dowMap[dow].done++;
			}
		}
		const labels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
		return labels.map((label, i) => ({
			label,
			done: dowMap[i].done,
			total: dowMap[i].total,
			pct: dowMap[i].total > 0 ? Math.round((dowMap[i].done / dowMap[i].total) * 100) : 0
		}));
	});

	// Per-habit streak and completion data
	const habitStreaks = $derived.by(() => {
		return habits.filter(h => h.type !== 'tracker' && h.quickCheckin !== true).map(h => {
			const s = streak(h);
			let done = 0, total = 0;
			for (const day of progressDays) {
				if (!isScheduled(h, day)) continue;
				total++;
				const e = getLogEntry(dk(day), h.id);
				if (h.type === 'break' ? e === 'kept' : !!e) done++;
			}
			return { id: h.id, name: h.name, type: h.type, streak: s, done, total, pct: total > 0 ? Math.round((done / total) * 100) : 0 };
		}).sort((a, b) => b.streak - a.streak);
	});

	const longestStreakThisYear = $derived.by(() => {
		let m = 0;
		for (const h of habits) {
			if (h.type === 'tracker' || h.quickCheckin === true) continue;
			m = Math.max(m, longestStreakInCalendarYear(h));
		}
		return m;
	});

	const currentBestStreak = $derived(habitStreaks[0]?.streak ?? 0);


const checkinStreaks = $derived.by(() => {
return habits.filter(h => h.type === 'tracker' || h.quickCheckin === true).map(h => {
const s = streak(h);
let done = 0, total = 0;
for (const day of progressDays) {
if (!isScheduled(h, day)) continue;
total++;
const e = getLogEntry(dk(day), h.id);
if (h.type === 'break' ? e === 'kept' : !!e) done++;
}
return { id: h.id, name: h.name, type: h.type, streak: s, done, total, pct: total > 0 ? Math.round((done / total) * 100) : 0 };
}).sort((a, b) => b.streak - a.streak);
});

	// Weekly trend (last 4 weeks completion %, with change vs previous week)
	const weeklyTrend = $derived.by(() => {
		const weeks: { label: string; pct: number; done: number; total: number; change: number | null }[] = [];
		const now = new Date();
		now.setHours(0, 0, 0, 0);
		for (let w = 3; w >= 0; w--) {
			const weekEnd = new Date(now);
			weekEnd.setDate(now.getDate() - (w * 7));
			const weekStart = new Date(weekEnd);
			weekStart.setDate(weekEnd.getDate() - 6);
			let done = 0, total = 0;
			const d = new Date(weekStart);
			while (d <= weekEnd) {
				const key = dk(d);
				// zwj1: weekly trend should reflect real habit completion, not
				// quick check-ins (water, vitamins, …) which inflate the totals.
				for (const h of habits.filter(h => h.type !== 'tracker' && h.quickCheckin !== true)) {
					if (!isScheduled(h, d)) continue;
					total++;
					const e = getLogEntry(key, h.id);
					if (h.type === 'break' ? e === 'kept' : !!e) done++;
				}
				d.setDate(d.getDate() + 1);
			}
			const label = w === 0 ? 'This wk' : w === 1 ? 'Last wk' : `${w}w ago`;
			const pct = total > 0 ? Math.round((done / total) * 100) : 0;
			const prev = weeks[weeks.length - 1];
			const change = prev && prev.total > 0 && total > 0 ? pct - prev.pct : null;
			weeks.push({ label, pct, done, total, change });
		}
		return weeks;
	});

	let historySubtab = $state<'calendar' | 'log'>('log');
	let allSubtab = $state<'list' | 'log'>('list');
	let allLogSearchQuery = $state('');
	let allLogFilterCategory = $state<string>('all');

	// Heatmap data
	const heatmapDays = $derived.by(() => {
		// xfix9: heatmap always shows 26 weeks (182 days) regardless of the
		// pRange filter — the filter controls the Progress tab, not the header heatmap.
		const lb = 181; // 26 weeks = 6 months of consistency history
		const days: Date[] = [];
		const hd = new Date();
		hd.setHours(0, 0, 0, 0);
		hd.setDate(hd.getDate() - lb);
		const he = new Date();
		he.setHours(23, 59, 59, 999);
		while (hd <= he) {
			days.push(new Date(hd));
			hd.setDate(hd.getDate() + 1);
		}
		return days;
	});

	function heatmapCell(day: Date): { level: number; pct: number; scheduled: number; done: number; label: string } {
		const k = dk(day);
		// zwj1: Completion heatmap reflects scheduled habits only (not quick
		// check-ins) so a missed water log doesn't drag the day's intensity.
		const sc = habits.filter((h) => isScheduled(h, day) && h.quickCheckin !== true);
		let dn = 0;
		for (const h of sc) {
			const e = getLogEntry(k, h.id);
			if (h.type === 'break') {
				if (e === 'kept') dn++;
			} else if (e) dn++;
		}
		const p = sc.length ? dn / sc.length : 0;
		// psnx: explicit 5-step level (0 = nothing scheduled, 1-4 = quartiles)
		// so the cell color comes from a discrete palette rather than a
		// continuous opacity that's hard to read.
		const level = !sc.length ? 0 : p === 0 ? 1 : p < 0.5 ? 2 : p < 1 ? 3 : 4;
		const niceDate = day.toLocaleDateString('en-US', {
			weekday: 'short',
			month: 'short',
			day: 'numeric'
		});
		const label = sc.length
			? `${niceDate} · ${dn}/${sc.length} done (${Math.round(p * 100)}%)`
			: `${niceDate} · No habits scheduled`;
		return { level, pct: p, scheduled: sc.length, done: dn, label };
	}

	// psnx: GitHub-style heatmap layout helper. Returns 7 weekday rows ×
	// N week columns, with each cell either a real day or `null` for the
	// padding cells before/after the data window. Anchored on the
	// rightmost column = the week of `today`, columns expand backward.
	const heatmapMatrix = $derived.by(() => {
		const days = heatmapDays;
		if (!days.length) return { rows: [] as (Date | null)[][], weekStartDays: [] as Date[] };
		const last = days[days.length - 1];
		const lastDow = (last.getDay() + 6) % 7; // Mon=0 … Sun=6
		const padEnd = 6 - lastDow;
		const first = days[0];
		const firstDow = (first.getDay() + 6) % 7;
		const padStart = firstDow;
		const padded: (Date | null)[] = [
			...Array.from({ length: padStart }, () => null),
			...days,
			...Array.from({ length: padEnd }, () => null)
		];
		const numWeeks = padded.length / 7;
		const rows: (Date | null)[][] = Array.from({ length: 7 }, () => []);
		const weekStartDays: Date[] = [];
		for (let w = 0; w < numWeeks; w++) {
			for (let d = 0; d < 7; d++) {
				rows[d].push(padded[w * 7 + d]);
			}
			const firstReal = padded.slice(w * 7, (w + 1) * 7).find((x): x is Date => !!x) ?? null;
			weekStartDays.push(firstReal ?? new Date());
		}
		return { rows, weekStartDays };
	});

	// Month labels span week columns so "Dec"/"May" are not squeezed into one narrow cell.
	const heatmapMonthLabels = $derived.by(() => {
		const weeks = heatmapMatrix.weekStartDays;
		if (!weeks.length) return [] as { label: string; startCol: number; span: number }[];
		const out: { label: string; startCol: number; span: number }[] = [];
		let groupStart = 0;
		let groupMonth = weeks[0]!.getMonth();
		let groupYear = weeks[0]!.getFullYear();
		for (let i = 1; i <= weeks.length; i++) {
			const atEnd = i === weeks.length;
			const d = atEnd ? null : weeks[i];
			if (atEnd || d!.getMonth() !== groupMonth || d!.getFullYear() !== groupYear) {
				out.push({
					label: weeks[groupStart]!.toLocaleDateString('en-US', { month: 'short' }),
					startCol: groupStart + 2,
					span: i - groupStart
				});
				if (!atEnd) {
					groupStart = i;
					groupMonth = d!.getMonth();
					groupYear = d!.getFullYear();
				}
			}
		}
		return out;
	});

	function checkinHeatmapCell(day: Date): { opacity: number; label: string } {
		const k = dk(day);
		const sc = habits.filter((h) => isScheduled(h, day) && (h.type === 'tracker' || h.quickCheckin === true));
		let dn = 0;
		for (const h of sc) {
			const e = getLogEntry(k, h.id);
			if (h.type === 'break') {
				if (e === 'kept') dn++;
			} else if (e) dn++;
		}
		const p = sc.length ? dn / sc.length : 0;
		const op = p === 0 ? 0.08 : p < 0.5 ? 0.3 : p < 1 ? 0.65 : 1;
		return {
			opacity: op,
			label:
				day.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) +
				': ' +
				Math.round(p * 100) +
				'%'
		};
	}

	function habitProgress(h: Habit, days: Date[]) {
		const isAvoid = h.type === 'break';
		let p = 0,
			dn = 0,
			sl = 0;

		for (const day of days) {
			if (isScheduled(h, day)) {
				p++;
				const e = getLogEntry(dk(day), h.id);
				if (isAvoid) {
					if (e === 'kept') dn++;
					if (e === 'broke') sl++;
				} else if (e) dn++;
			}
		}

		const pct = p ? Math.round((dn / p) * 100) : 0;
		return { p, dn, sl, pct };
	}

	// ─── WaniKani integration ────────────────────────────────────────────────────

	interface WkData {
		level: number;
		username: string;
		lessons: number;
		reviews: number;
		nextReview: string | null;
		error: string | null;
		loading: boolean;
	}

	interface WkSnapshot {
		level: number;
		/** Pending-after count for partial saves; pre-completion (i.e. work done) for completed days. */
		lessons: number;
		/** Pending-after count for partial saves; pre-completion (i.e. work done) for completed days. */
		reviews: number;
		savedAt: string;
		/** True when the user completed all pending work for this day */
		completed?: boolean;
		/** True when this snapshot was saved because work was actually done (counts decreased). Entries without this flag are phantom entries from old code and are pruned on load. */
		workSaved?: boolean;
		/** Work done that day (counts that decreased). Authoritative for display; prefer over `reviews`/`lessons` which can mean different things. */
		reviewsDone?: number;
		lessonsDone?: number;
	}

	interface WkDayBaseline {
		date: string;
		reviews: number;
		lessons: number;
	}

	const WK_HISTORY_KEY = 'ritual_wk_daily';
	const WK_TODAY_BASELINE_KEY = 'ritual_wk_today_baseline';

	function getWkTodayBaseline(): WkDayBaseline | null {
		if (typeof localStorage === 'undefined') return null;
		try {
			const raw = localStorage.getItem(WK_TODAY_BASELINE_KEY);
			return raw ? JSON.parse(raw) : null;
		} catch { return null; }
	}

	function setWkTodayBaseline(date: string, reviews: number, lessons: number): void {
		if (typeof localStorage === 'undefined') return;
		localStorage.setItem(WK_TODAY_BASELINE_KEY, JSON.stringify({ date, reviews, lessons }));
	}

	function loadWkHistory(): Record<string, WkSnapshot> {
		if (typeof localStorage === 'undefined') return {};
		try {
			const raw = JSON.parse(localStorage.getItem(WK_HISTORY_KEY) || '{}') as Record<string, WkSnapshot>;
			// Phantom guard. A snapshot must have either a workSaved flag (real work
			// detected by counts decreasing) or a completed flag (all pending work
			// finished). Even with those flags, we require a non-zero work signal —
			// some legacy buggy paths could write 0/0 entries with workSaved set.
			const history: Record<string, WkSnapshot> = {};
			for (const [key, snap] of Object.entries(raw)) {
				if (snap.completed !== true && snap.workSaved !== true) continue;
				const reviewsDone = snap.reviewsDone ?? snap.reviews ?? 0;
				const lessonsDone = snap.lessonsDone ?? snap.lessons ?? 0;
				if (snap.completed !== true && reviewsDone <= 0 && lessonsDone <= 0) continue;
				history[key] = snap;
			}
			if (Object.keys(history).length !== Object.keys(raw).length) {
				localStorage.setItem(WK_HISTORY_KEY, JSON.stringify(history));
			}
			return history;
		} catch { return {}; }
	}

	function saveWkSnapshot(dateKey: string, snap: WkSnapshot): void {
		if (typeof localStorage === 'undefined') return;
		// Don't save snapshots with zero work unless marked completed
		if (snap.reviews === 0 && snap.lessons === 0 && !snap.completed) return;
		const history = loadWkHistory();
		history[dateKey] = snap;
		localStorage.setItem(WK_HISTORY_KEY, JSON.stringify(history));
		wkHistory = history;
	}

	let wk = $state<WkData>({ level: 0, username: '', lessons: 0, reviews: 0, nextReview: null, error: null, loading: false });
	let wkKeyPresent = $state(false);
	let wkHistory = $state<Record<string, WkSnapshot>>(typeof window !== 'undefined' ? loadWkHistory() : {});

	async function fetchWk(): Promise<void> {
		const key = typeof localStorage !== 'undefined' ? localStorage.getItem('ritual_wanikani_key') : null;
		wkKeyPresent = !!key;
		if (!key) return;
		wk.loading = true;
		wk.error = null;
		try {
			const headers = { 'Authorization': `Bearer ${key}`, 'Wanikani-Revision': '20170710' };
			const [userRes, sumRes] = await Promise.all([
				fetch('https://api.wanikani.com/v2/user', { headers }),
				fetch('https://api.wanikani.com/v2/summary', { headers })
			]);
			if (!userRes.ok || !sumRes.ok) { wk.error = `API error ${userRes.status}`; wk.loading = false; return; }
			const userData = await userRes.json();
			const sumData = await sumRes.json();
			wk.level = userData.data?.level ?? 0;
			wk.username = userData.data?.username ?? '';
			interface WkSummaryData {
				data?: {
					lessons?: Array<{ subject_ids?: unknown[] }>;
					reviews?: Array<{ subject_ids?: unknown[] }>;
				};
			}
			wk.lessons = ((sumData as WkSummaryData).data?.lessons ?? []).reduce((n: number, b) => n + (b.subject_ids?.length ?? 0), 0);
			wk.reviews = ((sumData as WkSummaryData).data?.reviews ?? []).reduce((n: number, b) => n + (b.subject_ids?.length ?? 0), 0);
			wk.nextReview = sumData.data?.next_reviews_at ?? null;
			// Only save snapshot when work is actually done (counts decreased from baseline)
		if (wk.level > 0) {
			const todayKey = today();
			const baseline = getWkTodayBaseline();
			const todayBaseline = baseline?.date === todayKey ? baseline : null;
			const todaySnap = wkHistory[todayKey];
			const currentTotal = wk.reviews + wk.lessons;

			if (!todayBaseline) {
				// First visit today — record baseline, don't save to history yet
				setWkTodayBaseline(todayKey, wk.reviews, wk.lessons);
			} else if (!todaySnap?.completed) {
				// Have a baseline — save only when counts decrease (work was done)
				const previousReviews = todaySnap?.reviews ?? todayBaseline.reviews;
				const previousLessons = todaySnap?.lessons ?? todayBaseline.lessons;
				const previousTotal = previousReviews + previousLessons;

				if (currentTotal < previousTotal) {
					// Track cumulative work done across the day so the row label is honest.
					const newReviewsDone = Math.max(0, previousReviews - wk.reviews);
					const newLessonsDone = Math.max(0, previousLessons - wk.lessons);
					const reviewsDone = (todaySnap?.reviewsDone ?? 0) + newReviewsDone;
					const lessonsDone = (todaySnap?.lessonsDone ?? 0) + newLessonsDone;
					const savedAt = new Date().toISOString();

					if (currentTotal > 0) {
						// Partial work done — store pending-after AND cumulative work done
						saveWkSnapshot(todayKey, {
							level: wk.level,
							lessons: wk.lessons,
							reviews: wk.reviews,
							reviewsDone,
							lessonsDone,
							workSaved: true,
							savedAt
						});
					} else {
						// All work completed! Snapshot represents a fully-cleared day
						saveWkSnapshot(todayKey, {
							level: wk.level,
							lessons: lessonsDone,
							reviews: reviewsDone,
							reviewsDone,
							lessonsDone,
							completed: true,
							workSaved: true,
							savedAt
						});
					}
				}
			}
		}
		} catch (e: unknown) {
			wk.error = e instanceof Error ? e.message : 'Network error';
		}
		wk.loading = false;
	}

	// Sorted WK history entries for chart rendering
	const wkHistoryEntries = $derived(
		(Object.entries(wkHistory) as [string, WkSnapshot][]).sort(([a], [b]) => a.localeCompare(b))
	);

	// Unique levels seen over time for level-up detection
	const wkLevelUps = $derived((() => {
		const entries = wkHistoryEntries;
		const ups: { date: string; level: number }[] = [];
		let prevLevel = 0;
		for (const [date, snap] of entries) {
			if (snap.level > prevLevel && prevLevel > 0) ups.push({ date, level: snap.level });
			prevLevel = snap.level;
		}
		return ups;
	})());

	function wkNextReviewLabel(): string {
		if (!wk.nextReview) return '';
		const d = new Date(wk.nextReview);
		const now = new Date();
		const diffMs = d.getTime() - now.getTime();
		if (diffMs <= 0) return 'Now';
		const mins = Math.round(diffMs / 60000);
		if (mins < 60) return `${mins}m`;
		const hrs = Math.round(mins / 60);
		return `${hrs}h`;
	}

	$effect(() => {
		// Fetch WaniKani data and clean stale history when component mounts
		if (typeof window !== 'undefined') {
			// Clean any zero-value entries that may have accumulated in localStorage
			wkHistory = loadWkHistory();
			fetchWk();
		}
	});
</script>

<!-- ─── Phase 5: Habits header ─── -->
<div class="card card--overflow-visible hab-header">
	<div class="hab-header-inner">
		<div class="hab-header-summary">
			<Donut
				value={todayDoneCount}
				max={todayTotalCount || 1}
				size={56}
				thickness={5}
				color="var(--g400)"
			>
				<span class="hab-donut-center">
					<span style:font-family="var(--sf)" style="font-size:var(--text-sm);font-weight:500">{todayDoneCount}</span><span style="font-size:var(--text-2xs);color:var(--tx3)">/{todayTotalCount}</span>
				</span>
			</Donut>
			<div class="hab-header-copy">
				<span class="hab-header-kicker">HABITS · TODAY</span>
				<div class="hab-header-title-line">
					<span class="hab-h1" style:font-family="var(--sf)">
						{todayDoneCount >= todayTotalCount && todayTotalCount > 0 ? 'All kept.' : todayDoneCount > 0 ? 'Keep going.' : 'Begin.'}
					</span>
				</div>
				<span class="hab-sub" style:font-family="var(--sf)">
					Longest {longestStreakThisYear}d · Best {currentBestStreak}d
				</span>
			</div>
		</div>
		<div class="hab-header-heatmap">
			<div class="hab-heatmap-head">
				<span class="hab-header-kicker">6-MONTH CONSISTENCY</span>
				<div class="hab-heatmap-legend" aria-hidden="true">
					<span class="hab-heatmap-legend-label">None</span>
					<div class="hab-heatmap-legend-scale">
						{#each [1, 2, 3, 4] as lvl (lvl)}
							<div class="hab-heatmap-cell hab-heatmap-cell--lvl-{lvl}"></div>
						{/each}
					</div>
					<span class="hab-heatmap-legend-label">All</span>
				</div>
			</div>
			<div class="hab-heatmap-scroll">
				<div
					class="hab-heatmap-board"
					style="--heatmap-weeks: {heatmapMatrix.rows[0]?.length ?? 26}"
					role="group"
					aria-label="Habit completion heatmap — select a day to view its habit logs"
				>
					<div class="hab-heatmap-rows">
						<div class="hab-heatmap-col-head">
							<span class="hab-heatmap-row-lbl" aria-hidden="true"></span>
							{#each heatmapMonthLabels as month (`${month.label}-${month.startCol}`)}
								<span
									class="hab-heatmap-col-lbl"
									style="grid-column: {month.startCol} / span {month.span}"
								>{month.label}</span>
							{/each}
						</div>
						{#each heatmapMatrix.rows as dayRow, dayIdx (dayIdx)}
							<div class="hab-heatmap-row">
								<span class="hab-heatmap-row-lbl" title={(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'])[dayIdx] ?? ''} aria-hidden="true">
									{(['M', 'T', 'W', 'T', 'F', 'S', 'S'])[dayIdx] ?? ''}
								</span>
								{#each dayRow as day, weekIdx (weekIdx)}
									{#if day === null}
										<div class="hab-heatmap-cell hab-heatmap-cell--empty" aria-hidden="true"></div>
									{:else}
										{@const cell = heatmapCell(day)}
										<button
											type="button"
											class="hab-heatmap-cell hab-heatmap-cell--lvl-{cell.level}"
											title={cell.label}
											aria-label={`View habit logs for ${cell.label}`}
											onclick={() => openHeatmapDay(day)}
										></button>
									{/if}
								{/each}
							</div>
						{/each}
					</div>
				</div>
			</div>
		</div>
	</div>
</div>
<div class="hab-view-toolbar">
	<Tabs
		class="hab-view-tabs"
		tabs={[...HABITS_VIEW_TABS]}
		value={habitsViewTab}
		onchange={(id) => goto(`/habits?view=${id}`)}
	/>
	<Button kind="primary" size="sm" onclick={() => goto('/habits?edit=new')}>+ New habit</Button>
</div>

{#if habitArchiveUndo && !editId}
	<div class="habits-archive-bar card" role="status" aria-live="polite">
		<span class="habits-archive-bar__text">Archived habit.</span>
		<button type="button" class="btns habits-archive-bar__undo" onclick={undoArchiveHabit}>Undo</button>
	</div>
{/if}

{#if archiveConfirmHabit}
	<Modal open={true} title="Archive habit?" size="sm" onclose={cancelArchiveHabit}>
		{#snippet children()}
			<p class="habits-archive-modal__copy">
				<strong>{archiveConfirmHabit.name}</strong> will be hidden from active Habits views, including Today and
				check-off lists. Past logs and history are kept. You can undo right after archiving or restore later from
				Archived habits.
			</p>
		{/snippet}
		{#snippet footer()}
			<Button kind="secondary" onclick={cancelArchiveHabit}>Cancel</Button>
			<Button kind="primary" onclick={confirmArchiveHabit}>Archive habit</Button>
		{/snippet}
	</Modal>
{/if}

{#if editId}
	<!-- ─── Habit Form ─────────────────────────────────────────────────────────── -->
	<Modal
		open={true}
		title={editingHabit ? 'Edit habit' : 'New habit'}
		size="md"
		onclose={cancelEdit}
	>
		{#snippet children()}
			<div class="habit-form">
		<div class="field">
			<span class="field-label" id="type-label">Type</span>
			<div class="tog2" role="group" aria-labelledby="type-label">
				<button type="button" class="tog" class:gb={formType === 'build'} onclick={() => (formType = 'build')}>
					Build — do this ✓
				</button>
				<button type="button" class="tog" class:ra={formType === 'break'} onclick={() => (formType = 'break')}>
					Avoid — quit this ✗
				</button>
			</div>
		</div>

		<div class="field">
			<label for="hn">Name</label>
			<input
				type="text"
				id="hn"
				bind:value={formName}
				placeholder={formType === 'tracker' ? 'e.g. Showered 🚿, Pooped 💩...' : 'e.g. Morning run...'}
			/>
		</div>

		{#if formType === 'tracker'}
			<div class="field">
				<div class="tracker-hint">☑ Trackers appear as quick daily check-ins. They log yes/no each day without streak pressure.</div>
				<div class="tracker-suggestions">
					<span class="tracker-suggestions-lbl">Suggestions:</span>
					{#each ['Showered 🚿', 'Pooped 💩', 'Brushed teeth 🦷', 'Took meds 💊', 'Drank water 💧', 'Skincare 🧴'] as s (s)}
						<button type="button" class="tracker-sug-pill" onclick={() => (formName = s)}>{s}</button>
					{/each}
				</div>
			</div>
		{/if}

		<div class="field">
			<label for="hcat">Category</label>
			<Select id="hcat" bind:value={formCat}>
				<option value="">Uncategorized</option>
				{#each categories as cat (cat.id)}
					<option value={cat.id}>{cat.name}</option>
				{/each}
			</Select>
		</div>

		{#if formType !== 'tracker'}
		<div class="field">
			<span class="field-label" id="freq-label">Frequency{formFreqError ? '' : ''}</span>
			<div class="frow" role="group" aria-labelledby="freq-label">
				{#each FREQS as f (f.id)}
					<button type="button"
						class="fopt"
						class:on={formFreq === f.id}
						onclick={() => { formFreq = f.id; formFreqError = false; }}
					>
						{f.lb}
					</button>
				{/each}
			</div>
			{#if formFreqError}<span class="field-error">Please select a frequency</span>{/if}
		</div>

		{#if formFreq === 'weekly'}
			<div class="field">
				<label class="field-label" for="times-per-week">How many times per week?</label>
				<input id="times-per-week" type="number" min="1" max="7" bind:value={formTimesPerWeek} class="inp" style="width:72px" />
			</div>
		{:else if formFreq === 'monthly'}
			<div class="field">
				<label class="field-label" for="times-per-month">How many times per month?</label>
				<input id="times-per-month" type="number" min="1" max="31" bind:value={formTimesPerMonth} class="inp" style="width:72px" />
			</div>
		{:else if formFreq === 'custom'}
			<div class="field">
				<span class="field-label" id="days-label">Which days</span>
				<div class="drow" role="group" aria-labelledby="days-label">
					{#each WD as day, i (i)}
						<button type="button"
							class="dopt"
							class:on={formDays.includes(i)}
							onclick={() => toggleDay(i)}
						>
							{day[0]}
						</button>
					{/each}
				</div>
			</div>
		{/if}
		{/if}

		{#if formType !== 'tracker' && formFreq === 'daily'}
			<div class="field field--checkin-toggle">
				<button
					type="button"
					class="checkin-toggle-label"
					onclick={() => (formQuickCheckin = !formQuickCheckin)}
				>
					<span class="checkin-toggle-pill" class:on={formQuickCheckin} aria-hidden="true">
						<span class="checkin-toggle-thumb"></span>
					</span>
					<span class="checkin-toggle-text">
						<strong>Quick check-in</strong>
						<small>1-tap daily reminders like 💧 drank water, 💊 took vitamins, 🧘 stretched. Lives in the small footer list on the home tab — won't pull on your "Build habit" stats.</small>
					</span>
				</button>
			</div>
		{/if}

			</div>
		{/snippet}
		{#snippet footer()}
			<Button kind="secondary" onclick={cancelEdit}>Cancel</Button>
			<Button kind="primary" onclick={saveHabit}>Save habit</Button>
		{/snippet}
	</Modal>
{:else if view === 'all'}
	<!-- ─── All Habits View ──────────────────────────────────────────────────────── -->
	<Tabs
		class="hab-all-subtabs"
		tabs={[...ALL_SUBTAB_ITEMS]}
		value={allSubtab}
		onchange={(id) => (allSubtab = id as typeof allSubtab)}
	/>

	<div class="hab-all-body">
	{#if allSubtab === 'list'}
		{#if habits.length === 0}
			<div class="empty-state">
				<span class="empty-state-icon">🌿</span>
				No habits yet.
				<br />
				<button type="button" class="empty-link" onclick={() => goto('/habits?edit=new')}>+ New habit</button>
			</div>
		{:else}
			{@const checkinHabits = habits.filter(h => h.quickCheckin === true)}
			<div class="hab-all-list">
			<!-- enue: regular habits (build + avoid) grouped by category. -->
			{#each categoryOrder as cid (cid)}
				{@const catHabits = habits.filter((h) => (h.category || 'none') === cid && h.quickCheckin !== true)}
				{#if catHabits.length > 0}
					{@const cat = categories.find((c) => c.id === cid)}
					{@const catName = cat ? cat.name : 'Uncategorized'}
					{@const catColor = cat ? cat.color : 'var(--tx3)'}
					<div class="hab-all-cat-section">
						<div class="cat-hdr" style="cursor:default; pointer-events:none">
							<div class="cat-dot" style="background: {catColor}"></div>
							<span class="cat-nm">{catName}</span>
							<span class="cat-ct">{catHabits.length} habit{catHabits.length !== 1 ? 's' : ''}</span>
						</div>
						{#each catHabits as h (h.id)}
							{@const st = streak(h)}
							{@const sp = habitSparkValues(h)}
							{@const wk = habitThisWeekPct(h)}
							{@const habCat = categories.find((c) => c.id === h.category)}
							<div
								class="hab-all-row card"
								style="margin-bottom: var(--space-1); padding: var(--space-2) var(--space-3); align-items: center;"
							>
								<span
									class="hab-all-row-marker"
									class:hab-all-row-marker--break={h.type === 'break'}
									style={h.type !== 'break' && habCat?.color ? `background: ${habCat.color}` : undefined}
									aria-hidden="true"
								></span>
								<button
									type="button"
									class="hab-all-name-col"
									onclick={() => goto('/habits?edit=' + h.id)}
								>
									<div class="hab-all-name-line">
										<span class="hab-all-name">{h.name}</span>
										{#if h.type === 'break'}
											<span class="badge hab-all-avoid">avoid</span>
										{/if}
									</div>
									<div class="hab-all-meta">
										{#if habCat}<span>{habCat.name}</span><span aria-hidden="true"> · </span>{/if}<span>{freqLbl(h)}</span>
									</div>
								</button>
								<svg class="habit-sparkline" viewBox="0 0 80 28" width="80" height="28" aria-hidden="true">
									<rect x="0" y="0" width="80" height="28" rx="4" fill="var(--bg3)" />
									<polyline
										points={sparklinePoints(sp)}
										fill="none"
										stroke={st > 0 ? 'var(--g400)' : 'var(--tx3)'}
										stroke-width="1.5"
										stroke-linecap="round"
										stroke-linejoin="round"
									/>
								</svg>
								<div class="habit-stat">
									<span class="habit-stat-value" style:color={st > 0 ? 'var(--g400)' : 'var(--tx3)'}>{st}d</span>
									<span class="habit-stat-label">STREAK</span>
								</div>
								<div class="habit-stat">
									<span class="habit-stat-value">{wk}%</span>
									<span class="habit-stat-label">THIS WK</span>
								</div>
								<div class="hab-all-row-actions">
									<button type="button" class="ibtn" onclick={() => goto('/habits?edit=' + h.id)} aria-label="Edit habit">✎</button>
									<button type="button" class="hab-archive-btn" onclick={() => requestArchiveHabit(h.id)}>Archive</button>
								</div>
							</div>
						{/each}
					</div>
				{/if}
			{/each}
			<!-- enue: dedicated "Daily check-ins" section so quickCheckin
			     habits don't get mixed in with build/avoid habits and you
			     can see at a glance which lightweight reminders are
			     active. Sits at the bottom because it's a footer-style
			     surface (matches the Summary tab's check-ins divider). -->
			{#if checkinHabits.length > 0}
				<div class="hab-all-cat-section">
					<div class="cat-hdr" style="cursor:default; pointer-events:none">
						<div class="cat-dot" style="background: var(--b400)"></div>
						<span class="cat-nm">📋 Daily check-ins</span>
						<span class="cat-ct">{checkinHabits.length} reminder{checkinHabits.length !== 1 ? 's' : ''}</span>
					</div>
					{#each checkinHabits as h (h.id)}
						<div
							class="hab-all-row hab-all-row--checkin card"
							style="margin-bottom: var(--space-1); padding: var(--space-2) var(--space-3); align-items: center;"
						>
							<span class="hab-all-row-marker hab-all-row-marker--checkin" aria-hidden="true"></span>
							<button
								type="button"
								class="hab-all-name-col"
								onclick={() => goto('/habits?edit=' + h.id)}
							>
								<div class="hab-all-name-line">
									<span class="hab-all-name">{h.name}</span>
									<span class="badge badge--checkin">✓ Check-in</span>
								</div>
								<div class="hab-all-meta">
									<span>{freqLbl(h)}</span>
								</div>
							</button>
							<div class="hab-all-row-actions">
								<button type="button" class="ibtn" onclick={() => goto('/habits?edit=' + h.id)} aria-label="Edit habit">✎</button>
								<button type="button" class="hab-archive-btn" onclick={() => requestArchiveHabit(h.id)}>Archive</button>
							</div>
						</div>
					{/each}
				</div>
			{/if}
			</div>
		{/if}
	{:else}
		<!-- Log sub-view (moved from History) -->
		<!-- Search and filter controls -->
		<div class="habit-alllog-bar">
			<input
				type="text"
				class="habit-alllog-search"
				placeholder="Search habits…"
				bind:value={allLogSearchQuery}
			/>
			<select class="habit-alllog-category" bind:value={allLogFilterCategory}>
				<option value="all">All categories</option>
				{#each categories as cat (cat.id)}
					<option value={cat.id}>{cat.name}</option>
				{/each}
			</select>
			{#if allLogSearchQuery || allLogFilterCategory !== 'all'}
				<button
					type="button"
					class="btns"
					onclick={() => {
						allLogSearchQuery = '';
						allLogFilterCategory = 'all';
					}}
				>
					Clear
				</button>
			{/if}
		</div>
		{@const logEntries = Object.entries(getLogs()).sort(([a], [b]) => b.localeCompare(a)).filter(([, day]) => Object.keys(day).length > 0)}
		{@const allHistDates = [...new Set(logEntries.map(([d]) => d))].sort((a,b) => b.localeCompare(a))}
		{#if allHistDates.length === 0}
			<div class="empty-state">
				<span class="empty-state-icon">📋</span>
				No habits logged yet.
			</div>
		{:else}
			{#each allHistDates as dKey (dKey)}
				{@const d = new Date(dKey + 'T12:00:00')}
				{@const isToday = dKey === today()}
				{@const isYest = dKey === (() => { const y = new Date(); y.setDate(y.getDate()-1); return dk(y); })()}
				{@const dLabel = isToday ? 'Today' : isYest ? 'Yesterday' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined })}
				{@const dayLog = getLogs()[dKey] ?? {}}
				{@const wkSnap = wkKeyPresent ? wkHistory[dKey] : null}
				{@const wkRev = wkSnap ? (wkSnap.reviewsDone ?? 0) : 0}
				{@const wkLes = wkSnap ? (wkSnap.lessonsDone ?? 0) : 0}
				<!-- f798: log view should show what was actually done that day,
				     not what was merely available in WK queues. Using fallback
				     to `reviews`/`lessons` caused yesterday/today rows to appear
				     even when nothing was completed. -->
				{@const hasWkWork = !!(wkSnap && (wkSnap.completed === true || wkRev > 0 || wkLes > 0))}
				{@const filteredEntries = Object.entries(dayLog).filter(([hid]) => {
					const h = habits.find(x => x.id === hid);
					if (!h) return false;
					const matchSearch = allLogSearchQuery === '' || h.name.toLowerCase().includes(allLogSearchQuery.toLowerCase());
					const matchCategory = allLogFilterCategory === 'all' || h.category === allLogFilterCategory;
					return matchSearch && matchCategory;
				})}
				{@const showWk = hasWkWork && (allLogSearchQuery === '' || 'wanikani'.includes(allLogSearchQuery.toLowerCase())) && (allLogFilterCategory === 'all' || /* wanikani has no category, so skip category filter for it */ true)}
				{#if filteredEntries.length > 0 || showWk}
				<div
					id="hab-log-{dKey}"
					class="habits-hist-row"
					class:habits-hist-row--selected={dKey === (uiState.viewDate || today())}
					class:habits-hist-row--bordered={allHistDates[allHistDates.indexOf(dKey) + 1] !== undefined}
				>
					<span class="habits-hist-row-date">{dLabel}</span>
					{#each filteredEntries as [hid, entry] (hid)}
						{@const h = habits.find(x => x.id === hid)}
						{#if h}
							{@const done = h.type === 'break' ? entry === 'kept' : !!entry}
							{@const slipped = h.type === 'break' ? entry === 'broke' : false}
							<span class="habits-hist-pill" class:done class:slipped style={done ? 'background: var(--g50); color: var(--g600)' : slipped ? 'background: var(--r50); color: var(--r600)' : 'background: var(--bd); color: var(--tx2)'}>
								{h.name}
								<span style="font-size: var(--text-xs); opacity: 0.7">{done ? (h.type === 'break' ? '✓' : h.type === 'tracker' ? '✓' : '✓') : slipped ? '✗' : '—'}</span>
							</span>
						{/if}
					{/each}
					{#if showWk}
						<span class="habits-hist-pill done" style="background: var(--b50); color: var(--b600)">
							🏯 WaniKani
							<span style="font-size: var(--text-xs); opacity: 0.7">{wkSnap?.completed ? '✓' : (wkRev > 0 ? `${wkRev}r` : '') + (wkRev > 0 && wkLes > 0 ? ' ' : '') + (wkLes > 0 ? `${wkLes}l` : '')}</span>
						</span>
					{/if}
				</div>
				{/if}
			{/each}
		{/if}
	{/if}
	{#if archivedHabits.length > 0}
		<div class="habits-archived-panel card">
			<div class="habits-archived-panel__head">
				<span class="habits-archived-panel__title">Archived habits ({archivedHabits.length})</span>
			</div>
			<div class="habits-archived-panel__body">
				<p class="habits-archived-panel__hint">
					Hidden from active Habits; past logs and history are kept until you restore.
				</p>
				<div class="habits-archived-panel__list" role="list">
					{#each archivedHabits as h (h.id)}
						<div class="habits-archived-panel__row" role="listitem">
							<span class="habits-archived-panel__name">{h.name}</span>
							<button
								type="button"
								class="habits-archived-panel__restore"
								onclick={() => restoreArchivedHabit(h.id)}
							>
								Restore
							</button>
						</div>
					{/each}
				</div>
			</div>
		</div>
	{/if}
	</div>
{:else if view === 'progress'}
	<!-- ─── Progress View ──────────────────────────────────────────────────────── -->

	{#if habits.length === 0}
		<div class="empty-state hab-progress-empty">
			<span class="empty-state-icon">🌿</span>
			No habits yet.
			<p class="hab-progress-empty-hint">
				Create a habit to see completion stats, streaks, and consistency trends.
			</p>
			<Button kind="ghost" size="sm" onclick={() => goto('/habits?edit=new')}>Create habit →</Button>
		</div>
	{:else}
	<div class="hab-range-bar">
		<span class="hab-range-label">Completion stats</span>
		<Switch
			options={[
				{ id: 'week', label: 'Week' },
				{ id: 'month', label: 'Month' },
				{ id: 'year', label: 'Year' }
			]}
			value={pRange}
			onchange={(id) => setRange(id)}
		/>
	</div>

	<!-- Weekly Trend (4 weeks) -->
	{#if weeklyTrend.some(w => w.total > 0)}
	<div class="card hab-analytics-card">
		<div class="hab-chart-head">
			<div class="sec-label" style="margin: 0">📈 Weekly trend</div>
			<span class="hab-chart-sub">Build habits completed each week</span>
		</div>
		<div class="hab-chart-body">
			<div class="hab-chart-axis" aria-hidden="true">
				<span>100%</span>
				<span>50%</span>
				<span>0%</span>
			</div>
			<div class="hab-trend-grid">
				{#each weeklyTrend as week (week.label)}
				{@const band = week.pct >= 80 ? 'high' : week.pct >= 50 ? 'mid' : week.pct > 0 ? 'low' : 'empty'}
				<div class="hab-chart-col" title="{week.label}: {week.done}/{week.total} ({week.pct}%)">
					<span class="hab-chart-pct">{week.total > 0 ? `${week.pct}%` : '—'}</span>
					<div class="hab-chart-bar-bg">
						<div class="hab-chart-grid-line hab-chart-grid-line--top"></div>
						<div class="hab-chart-grid-line hab-chart-grid-line--mid"></div>
						{#if week.total > 0}
							<div class="hab-chart-bar-fill hab-chart-bar-fill--{band}" style="height: {Math.max(week.pct, 3)}%"></div>
						{/if}
					</div>
					<span class="hab-chart-meta">{week.done}/{week.total}</span>
					{#if week.change !== null}
						<span class="hab-chart-change" class:hab-chart-change--up={week.change > 0} class:hab-chart-change--down={week.change < 0}>
							{week.change > 0 ? '▲' : week.change < 0 ? '▼' : '·'} {week.change > 0 ? '+' : ''}{week.change}
						</span>
					{:else}
						<span class="hab-chart-change hab-chart-change--neutral">·</span>
					{/if}
					<span class="hab-chart-label">{week.label}</span>
				</div>
				{/each}
			</div>
		</div>
	</div>
	{/if}

	<!-- Day-of-Week Analysis -->
	{#if dowAnalysis.some(d => d.total > 0)}
	{@const dowBest = dowAnalysis.reduce((a, b) => (b.pct > a.pct ? b : a), dowAnalysis[0] ?? { label: '', pct: 0, done: 0, total: 0 })}
	<div class="card hab-analytics-card">
		<div class="hab-chart-head">
			<div class="sec-label" style="margin: 0">📊 Best days</div>
			<span class="hab-chart-sub">{dowBest.total > 0 ? `Strongest on ${dowBest.label} (${dowBest.pct}%)` : 'Completion by day of week'}</span>
		</div>
		<div class="hab-chart-body">
			<div class="hab-chart-axis" aria-hidden="true">
				<span>100%</span>
				<span>50%</span>
				<span>0%</span>
			</div>
			<div class="hab-dow-grid">
				{#each dowAnalysis as day (day.label)}
				{@const band = day.pct >= 80 ? 'high' : day.pct >= 50 ? 'mid' : day.pct > 0 ? 'low' : 'empty'}
				<div class="hab-chart-col" class:hab-chart-col--best={day.label === dowBest.label && day.pct > 0} title="{day.label}: {day.done}/{day.total} ({day.pct}%)">
					<span class="hab-chart-pct">{day.total > 0 ? `${day.pct}%` : '—'}</span>
					<div class="hab-chart-bar-bg">
						<div class="hab-chart-grid-line hab-chart-grid-line--top"></div>
						<div class="hab-chart-grid-line hab-chart-grid-line--mid"></div>
						{#if day.total > 0}
							<div class="hab-chart-bar-fill hab-chart-bar-fill--{band}" style="height: {Math.max(day.pct, 3)}%"></div>
						{/if}
					</div>
					<span class="hab-chart-meta">{day.done}/{day.total}</span>
					<span class="hab-chart-label">{day.label}</span>
				</div>
				{/each}
			</div>
		</div>
		<p class="hab-chart-footnote">Heights compare each day's completion %. Tip: schedule the toughest habits on your strongest day.</p>
	</div>
	{/if}

	<!-- Streaks: Habit & Check-in (side by side) -->
	<div class="hab-streaks-container">
		<!-- Streak Leaderboard -->
		{#if habitStreaks.length > 0}
		<div class="card hab-analytics-card">
			<div class="sec-label" style="margin: 0 0 var(--space-2)">🏆 Streak leaderboard</div>
			<div class="hab-streaks-list">
				<!-- l6am: rows are clickable buttons that open the habit's edit
				     screen (same pattern as All view cards), so users can drill
				     into a habit straight from the leaderboard. -->
				{#each habitStreaks.slice(0, 8) as hs (hs.id)}
				<button
					type="button"
					class="hab-streak-row hab-streak-row--clickable"
					onclick={() => goto('/habits?edit=' + hs.id)}
					aria-label={`Open habit ${hs.name}`}
				>
					<div class="hab-streak-info">
						<span class="hab-streak-name">{hs.name}</span>
						<span class="hab-streak-meta">{hs.pct}% · {hs.done}/{hs.total}</span>
					</div>
					<div class="hab-streak-badge" class:hab-streak-badge--fire={hs.streak >= 7} class:hab-streak-badge--warm={hs.streak >= 3 && hs.streak < 7}>
						{hs.streak > 0 ? '🔥' : '—'} {hs.streak}d
					</div>
					<div class="hab-streak-bar-bg">
						<div class="hab-streak-bar-fill" style="width: {hs.pct}%"></div>
					</div>
				</button>
				{/each}
			</div>
		</div>
		{/if}

		<!-- Check-in Streaks -->
		{#if checkinStreaks.length > 0}
		<div class="card hab-analytics-card">
			<div class="hab-streak-view-bar">
				<div class="sec-label" style="margin: 0">📋 Check-in streaks</div>
				<Switch
					options={[
						{ id: 'list', label: 'List' },
						{ id: 'heatmap', label: 'Heatmap' }
					]}
					value={uiState.checkinStreaksView || 'heatmap'}
					onchange={(id) => (uiState.checkinStreaksView = id)}
				/>
			</div>
			{#if uiState.checkinStreaksView === 'list'}
			<div class="hab-streaks-list">
				<!-- l6am: same drill-in affordance as Streak leaderboard. -->
				{#each checkinStreaks.slice(0, 8) as hs (hs.id)}
				<button
					type="button"
					class="hab-streak-row hab-streak-row--clickable"
					onclick={() => goto('/habits?edit=' + hs.id)}
					aria-label={`Open check-in ${hs.name}`}
				>
					<div class="hab-streak-info">
						<span class="hab-streak-name">{hs.name}</span>
						<span class="hab-streak-meta">{hs.pct}% · {hs.done}/{hs.total}</span>
					</div>
					<div class="hab-streak-badge" class:hab-streak-badge--fire={hs.streak >= 7} class:hab-streak-badge--warm={hs.streak >= 3 && hs.streak < 7}>
						{hs.streak > 0 ? '🔥' : '—'} {hs.streak}d
					</div>
					<div class="hab-streak-bar-bg">
						<div class="hab-streak-bar-fill" style="width: {hs.pct}%"></div>
					</div>
				</button>
				{/each}
			</div>
			{:else}
			<div style="display: flex; flex-direction: column; gap: var(--space-3)">
				{#each checkinStreaks.slice(0, 8) as hs (hs.id)}
				<button
					type="button"
					class="hab-streak-heatmap-row"
					onclick={() => goto('/habits?edit=' + hs.id)}
					aria-label={`Open check-in ${hs.name}`}
				>
					<div style="font-size: var(--text-sm); font-weight: 600; color: var(--tx2); margin-bottom: var(--space-1)">{hs.name}</div>
					<div class="hm">
						{#each heatmapDays as day (day)}
							{@const k = dk(day)}
							{@const h = habits.find(x => x.id === hs.id)}
							<!-- c4g2: quick check-ins / trackers are typically every-day,
							     so the "Not scheduled" cell + legend is just noise here.
							     Treat every day as scheduled in this view so the
							     heatmap reads as a clean done/not-done grid. -->
							{@const e = h ? getLogEntry(k, hs.id) : null}
							{@const done = h ? (h.type === 'break' ? e === 'kept' : !!e) : false}
							{@const op = done ? 1 : 0.08}
							<div
								class="hmc"
								style="background: var(--g400); opacity: {op}"
								title={done ? 'Done' : 'Not done'}
							></div>
						{/each}
					</div>
				</button>
				{/each}
			</div>
			<div class="hm-legend" style="margin-top: var(--space-2)">
				<span class="hm-legend-lbl">Not done</span>
				<div class="hmc" style="background: var(--g400); opacity: 0.08"></div>
				<span class="hm-legend-lbl">Done</span>
				<div class="hmc" style="background: var(--g400); opacity: 1"></div>
			</div>
			{/if}
		</div>
		{/if}
	</div>


	<!-- Build habits progress -->
	{#if buildHabits.length > 0}
		<div class="sec-label">Build habits</div>
		{#each buildHabits as h (h.id)}
			{@const prog = habitProgress(h, progressDays)}
			{@const cat = categories.find((c) => c.id === h.category)}
			<div class="card" style="padding: 11px 13px">
				<div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 5px">
					<div>
						<span style="font-size: var(--text-sm-md); font-weight: 500">{h.name}</span>{#if h.quickCheckin} <span class="badge badge--checkin">✓ Check-in</span>{/if}
						{#if cat}
							<span style="font-size: var(--text-xs); color: var(--tx3); margin-left: 5px">· {cat.name}</span>
						{/if}
					</div>
					<span style="font-size: var(--text-sm); font-weight: 500; color: var(--t400)">{prog.pct}%</span>
				</div>
				<div class="prog-bar-bg">
					<div class="prog-bar-fill" style="width: {prog.pct}%; background: var(--t400)"></div>
				</div>
				<div style="font-size: var(--text-xs); color: var(--tx2)">
					{h.type === 'break' ? `Avoided ${prog.dn}/${prog.p} days · ${prog.sl} slip${prog.sl !== 1 ? 's' : ''}` : `Completed ${prog.dn}/${prog.p} days`}
				</div>
			</div>
		{/each}
	{/if}

	<!-- WaniKani progress section -->
	{#if wkKeyPresent && wkHistoryEntries.length > 0}
		{@const latestSnap = wkHistoryEntries[wkHistoryEntries.length - 1][1]}
		{@const nDays = wkHistoryEntries.length}
		<div class="sec-label" style="margin-top: var(--space-3)">WaniKani</div>
		<div class="card wk-prog-card">
			<div class="wk-prog-header">
				<span class="wk-prog-icon">🏯</span>
				<span class="wk-prog-title">Level {latestSnap.level}</span>
				{#if wk.username}<span class="wk-prog-user">@{wk.username}</span>{/if}
				<span class="wk-prog-days">{nDays} day{nDays !== 1 ? 's' : ''} tracked</span>
			</div>
			<!-- Level progression dots over last 30 tracked days -->
			<div class="wk-prog-dots">
				{#each wkHistoryEntries.slice(-30) as [dateKey, snap] (dateKey)}
					{@const isToday = dateKey === today()}
					{@const isUp = wkLevelUps.some(u => u.date === dateKey)}
					<div
						class="wk-prog-dot"
						class:wk-prog-dot--today={isToday}
						class:wk-prog-dot--levelup={isUp}
						title="{dateKey}: Lv {snap.level} · {snap.reviews} reviews · {snap.lessons} lessons"
					></div>
				{/each}
			</div>
			{#if wkLevelUps.length > 0}
				<div class="wk-prog-levelups">
					{#each wkLevelUps.slice(-3) as up (up.date)}
						<span class="wk-prog-levelup-badge">↑ Lv {up.level} on {up.date.slice(5)}</span>
					{/each}
				</div>
			{/if}
			<div class="wk-prog-stats">
				<span>📚 Pending lessons: {latestSnap.lessons}</span>
				<span>🔁 Pending reviews: {latestSnap.reviews}</span>
			</div>
		</div>
	{/if}
	{/if}
{:else}
	<!-- ─── Today View (default) ───────────────────────────────────────────────── -->

	<!-- Day navigation -->
	<div class="day-nav">
		<h2 class="day-nav-title">{dateLabel(viewDate)}</h2>
		<div class="day-nav-tools">
			<div class="day-nav-date-cluster">
				{#if dateKey !== today()}
				<button type="button" class="btns soc-log-today-btn" onclick={goToToday}>Today</button>
				{/if}
				<button type="button" class="day-arrow" onclick={prevDay} aria-label="Previous day">‹</button>
				<input type="date" style:font-family="var(--sf)" class="input-date input-date-compact" value={dateKey} onchange={(e) => { uiState.viewDate = (e.target as HTMLInputElement).value; }} />
				<button type="button" class="day-arrow" onclick={nextDay} aria-label="Next day">›</button>
			</div>
		</div>
	</div>

	<!-- WaniKani card -->
	{#if wkKeyPresent}
	<div class="wk-card">
		<div class="wk-card-head">
			<span class="wk-card-icon">🏯</span>
			<span class="wk-card-title">WaniKani</span>
			{#if wk.level > 0}
				<span class="wk-card-level">Lv {wk.level}</span>
			{/if}
			<button type="button" class="wk-card-refresh" onclick={fetchWk} title="Refresh" aria-label="Refresh WaniKani data">↻</button>
		</div>
		{#if wk.loading}
			<div class="wk-card-body wk-card-body--loading">Loading…</div>
		{:else if wk.error}
			<div class="wk-card-body wk-card-body--error">⚠ {wk.error}</div>
		{:else if wk.level > 0}
			<div class="wk-card-body">
				<div class="wk-stat-row">
					<div class="wk-stat">
						<span class="wk-stat-val wk-stat-val--lessons">{wk.lessons}</span>
						<span class="wk-stat-label">Lessons</span>
					</div>
					<div class="wk-stat">
						<span class="wk-stat-val wk-stat-val--reviews">{wk.reviews}</span>
						<span class="wk-stat-label">Reviews</span>
					</div>
					{#if wk.nextReview}
					<div class="wk-stat">
						<span class="wk-stat-val wk-stat-val--next">{wkNextReviewLabel()}</span>
						<span class="wk-stat-label">Next review</span>
					</div>
					{/if}
				</div>
				{#if wk.reviews > 0}
					<a href="https://www.wanikani.com/review" target="_blank" rel="noopener noreferrer" class="wk-action-btn">
						Start reviews →
					</a>
				{:else if wk.lessons > 0}
					<a href="https://www.wanikani.com/lesson" target="_blank" rel="noopener noreferrer" class="wk-action-btn wk-action-btn--lessons">
						Start lessons →
					</a>
				{/if}
			</div>
		{:else}
			<div class="wk-card-body wk-card-body--empty">No data — check your API key in ⚙️ Settings</div>
		{/if}
	</div>
	{/if}

	<!-- ─── Daily check-ins (tracker habits) ─────────────────────────────────── -->
	{#if trackerHabitsToday.length > 0}
		<div class="daily-checkins">
			<div class="daily-checkins-hdr">
				<span class="daily-checkins-label">Daily check-ins</span>
				<span class="daily-checkins-count">{trackerHabitsToday.filter(h => !!getLogEntry(dateKey, h.id)).length}/{trackerHabitsToday.length}</span>
			</div>
			<div class="daily-checkins-pills">
				{#each trackerHabitsToday as h (h.id)}
					{@const entry = getLogEntry(dateKey, h.id)}
					{@const done = h.type === 'break' ? false : !!entry}
					{@const slipped = h.type === 'break' && entry === 'broke'}
					<button
						type="button"
						class="checkin-pill"
						class:done
						class:slipped
						onclick={() => {
							if (h.type === 'break') {
								// Break habits = things to avoid. Clicking the pill records
								// "I did the thing I'm trying to avoid" (slipped). It does NOT
								// mark the day as a kept-streak win — that's logged from the
								// dedicated kept/broke buttons in the All Habits view.
								// Two-state toggle: ○ → broke (😞) → ○.
								const current = getLogEntry(dateKey, h.id);
								if (current === 'broke') {
									setLogEntry(dateKey, h.id, undefined);
								} else {
									logAvoid(h.id, 'broke');
								}
							} else {
								toggleLog(h.id);
							}
						}}
						disabled={isFutureDate}
						aria-label="{h.name}: {done ? 'logged' : slipped ? 'slipped' : 'not logged'}"
					>
						<span class="checkin-pill-check">{done ? '✓' : slipped ? '😞' : '○'}</span>
						{h.name}
					</button>
				{/each}
				<button type="button" class="checkin-add-pill" onclick={() => goto('/habits?edit=new&checkin=1')}>+ Add</button>
			</div>
		</div>
	{/if}

	{#if regularScheduledToday.length === 0 && trackerHabitsToday.length === 0}
		<div class="empty-state">
			<span class="empty-state-icon">🌿</span>
			No habits scheduled for today.
			<br />
			<button type="button" class="empty-link" onclick={() => goto('/habits?edit=new')}>+ New habit</button>
		</div>
	{:else if regularScheduledToday.length === 0}
		<!-- Only trackers today — no category section needed -->
	{:else}
		{#each categoryOrder as cid (cid)}
			{@const catHabits = habitsByCategory[cid]}
			{#if catHabits && catHabits.length > 0}
				{@const cat = categories.find((c) => c.id === cid)}
				{@const catName = cat ? cat.name : 'Uncategorized'}
				{@const catColor = cat ? cat.color : 'var(--tx3)'}
				{@const doneCount = catHabits.filter((h) => {
					const e = getLogEntry(dateKey, h.id);
					return h.type === 'break' ? e === 'kept' : !!e;
				}).length}
				{@const collapsed = collCats[cid]}

				<div style="margin-bottom: var(--space-4)">
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<div class="cat-hdr" onclick={() => toggleCategory(cid)}>
						<div class="cat-dot" style="background: {catColor}"></div>
						<span class="cat-nm">{catName}</span>
						<span class="cat-ct">{doneCount}/{catHabits.length}</span>
						<span class="cat-collapse-icon" class:open={!collapsed}>▶</span>
					</div>

					{#if !collapsed}
						<div class="card hb-rows-wrap">
						{#each catHabits as h (h.id)}
							{@const entry = getLogEntry(dateKey, h.id)}
							{@const col = habitColorFor(h)}
							{@const s = streak(h)}

							{#if h.type === 'break'}
								{@const isBr = entry === 'broke'}
								{@const noteText = getNoteText(h.id)}
								<!-- zsoh: replace the dual "Kept it" / "Slipped" buttons
								     with the same single .chk button used by build
								     habits, except checked = "I slipped." Streak math
								     already treats no-log days as kept for break habits,
								     so the implicit default works. Card border tints
								     red when checked (slipped) instead of green
								     (build done). -->
								<div class="hb-row">
									<Checkbox
										checked={entry === 'broke'}
										onchange={(v) => logAvoid(h.id, v ? 'broke' : '')}
										label=""
									/>
									<div class="hb-row-info">
										<div class="hb-row-name" style:font-family="var(--sf)" class:hb-row-name--done={isBr}>{h.name}</div>
										<div class="hb-row-cat"><Chip tone="red">avoid</Chip></div>
									</div>
									<Sparkline values={habitSparkValues(h)} width={100} height={28} />
									<div class="hb-row-streak">
										<div class="hb-row-streak-num" style:font-family="var(--sf)">{s}<span class="hb-row-streak-unit">d</span></div>
										<div class="hb-row-streak-label">STREAK</div>
									</div>
									<div class="hb-row-freq"><Chip tone="neutral">{freqLbl(h)}</Chip></div>
									<div></div>
									<div class="hb-row-actions">
										<IconButton title="Edit habit" onclick={() => goto('/habits?edit=' + h.id)}>✎</IconButton>
										<button type="button" class="hab-archive-btn hab-archive-btn--row" onclick={() => requestArchiveHabit(h.id)}>Archive</button>
									</div>
								</div>
							{:else}
								{@const done = !!entry}
								{@const noteText = getNoteText(h.id)}
								<div class="hb-row">
									<Checkbox
										checked={done}
										onchange={isFutureDate ? undefined : () => toggleLog(h.id)}
										label=""
									/>
									<div class="hb-row-info">
										<div class="hb-row-name" style:font-family="var(--sf)" class:hb-row-name--done={done}>{h.name}</div>
									</div>
									<Sparkline values={habitSparkValues(h)} width={100} height={28} />
									<div class="hb-row-streak">
										<div class="hb-row-streak-num" style:font-family="var(--sf)">{s}<span class="hb-row-streak-unit">d</span></div>
										<div class="hb-row-streak-label">STREAK</div>
									</div>
									<div class="hb-row-freq"><Chip tone="neutral">{freqLbl(h)}</Chip></div>
									<div></div>
									<div class="hb-row-actions">
										<IconButton title="Edit habit" onclick={() => goto('/habits?edit=' + h.id)}>✎</IconButton>
										<button type="button" class="hab-archive-btn hab-archive-btn--row" onclick={() => requestArchiveHabit(h.id)}>Archive</button>
									</div>
									{#if openNoteId === h.id}
										<div class="notezone hb-row-note">
											<textarea class="note-ta" id="nta-{h.id}" placeholder="Add a note...">{noteText}</textarea>
											<div style="display: flex; gap: 5px; margin-top: var(--space-1)">
												<button type="button" class="btnp ui-btn-dense" onclick={() => saveNote(h.id)}>Save</button>
												<button type="button" class="text-link" onclick={() => (openNoteId = null)}>cancel</button>
											</div>
										</div>
									{:else if noteText.trim()}
										<div class="notezone hb-row-note">
											<div style="font-size: var(--text-2xs); color: var(--tx2); font-style: italic">&ldquo;{noteText}&rdquo;</div>
											<button type="button" class="text-link" style="font-size: var(--text-xs); margin-top: 3px" onclick={() => toggleNote(h.id)}>edit</button>
										</div>
									{/if}
								</div>
							{/if}
						{/each}
						</div>
					{/if}
				</div>
			{/if}
		{/each}
	{/if}
{/if}

<style>
	.day-nav {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		margin-bottom: var(--space-4);
	}

	.stat-card {
		background: var(--bg2);
		border-radius: var(--radius-md);
		padding: var(--space-3);
		text-align: center;
	}

	.stat-label {
		font-size: var(--text-xs);
		color: var(--tx2);
		text-transform: uppercase;
		letter-spacing: 0.5px;
	}

	.stat-value {
		font-family: var(--sf);
		font-size: var(--text-2xl);
		font-weight: 600;
		color: var(--stat-color, var(--g400));
	}

	.stat-sub {
		font-size: var(--text-xs);
		color: var(--tx3);
	}

	.statgrid {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: var(--space-2);
		margin-bottom: var(--space-4);
	}

	.hm {
		display: flex;
		flex-wrap: wrap;
		gap: 2px;
	}

	.hmc {
		width: 12px;
		height: 12px;
		border-radius: var(--radius-sm);
	}

	.notezone {
		margin-top: var(--space-2);
		padding-top: var(--space-2);
		border-top: 1px solid var(--bd);
	}

	.note-ta {
		width: 100%;
		min-height: 60px;
		padding: var(--space-2);
		background: var(--bg);
		border: 1px solid var(--bd);
		border-radius: var(--radius-sm);
		color: var(--tx);
		font-size: var(--text-sm);
		font-family: var(--ss);
		resize: vertical;
	}

	.hab-view-toolbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		flex-wrap: wrap;
		margin-top: var(--space-1-5);
		margin-bottom: var(--space-2);
		min-width: 0;
	}
	.hab-view-toolbar :global(.btn) {
		flex-shrink: 0;
	}
	.hab-view-tabs {
		flex: 1;
		min-width: 0;
		margin-bottom: 0;
	}
	.hab-all-subtabs {
		margin-bottom: 0;
	}
	.hab-all-body {
		padding-top: var(--space-3);
		min-width: 0;
	}
	.hab-progress-empty {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
	}
	.hab-progress-empty-hint {
		margin: var(--space-2) 0 var(--space-3);
		max-width: 28rem;
		font-size: var(--text-sm);
		color: var(--tx3);
		line-height: 1.5;
	}
	.hab-range-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		margin-bottom: var(--space-3);
		flex-wrap: wrap;
	}
	.hab-range-label {
		font-size: var(--text-base);
		font-weight: 500;
		color: var(--tx2);
	}
	.hab-streak-view-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		margin-bottom: var(--space-2);
		flex-wrap: wrap;
	}

	.habits-hist-row {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		padding: var(--space-1-5) 0;
		width: 100%;
		background: none;
		border: none;
		cursor: default;
		text-align: left;
		border-radius: 0;
		font-family: var(--sans);
		font-size: var(--text-sm);
		color: var(--tx);
		flex-wrap: wrap;
	}

	.habits-hist-row--bordered {
		border-bottom: 1px solid var(--bd);
	}

	.habits-hist-row--selected {
		background: color-mix(in srgb, var(--g400) 8%, var(--bg2));
		border-radius: var(--radius-sm);
		padding-left: var(--space-1);
		padding-right: var(--space-1);
		margin-left: calc(-1 * var(--space-1));
		margin-right: calc(-1 * var(--space-1));
	}

	.habits-hist-row-date {
		min-width: 90px;
		font-size: var(--text-sm);
		color: var(--tx2);
		font-weight: 500;
		flex-shrink: 0;
	}

	.habits-hist-pill {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		padding: var(--space-0-5) var(--space-1-5);
		border-radius: var(--radius-pill);
		font-size: var(--text-sm);
		font-weight: 500;
		white-space: nowrap;
		background: var(--bd);
		color: var(--tx2);
	}

	.hm-legend {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		margin-top: var(--space-1);
		margin-bottom: var(--space-3);
	}

	.hm-legend-lbl {
		font-size: var(--text-xs);
		color: var(--tx3);
	}

	/* ─── Habit Completion Heatmap ─── */
	/* psnx: redesigned to GitHub-style heatmap. Rows are weekdays; each
	   row is a horizontal scrolling strip of 7 weeks of 1-day cells. */
	.hab-heatmap-explainer {
		font-size: var(--text-xs);
		color: var(--tx3);
		margin: 0 0 var(--space-3);
		line-height: 1.4;
	}
	.hab-heatmap-head {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		margin: 0;
	}
	.hab-heatmap-info {
		width: 20px;
		height: 20px;
		border-radius: var(--radius-pill);
		border: 0.5px solid var(--bd2);
		background: var(--bg3);
		color: var(--tx2);
		font-size: var(--text-xs);
		font-weight: 700;
		font-family: var(--sf);
		cursor: help;
		line-height: 1;
		position: relative;
	}
	.hab-heatmap-info:hover::after,
	.hab-heatmap-info:focus-visible::after {
		content: attr(data-tip);
		position: absolute;
		top: calc(100% + var(--space-1));
		left: 0;
		z-index: 10;
		width: min(320px, 70vw);
		padding: var(--space-2);
		border-radius: var(--radius-sm);
		background: var(--bg3);
		border: 0.5px solid var(--bd2);
		color: var(--tx2);
		font-size: var(--text-2xs);
		font-weight: 500;
		text-align: left;
		line-height: 1.35;
		box-shadow: var(--shadow-sm);
	}
	.hab-heatmap-scroll {
		overflow-x: auto;
		overflow-y: visible;
		-webkit-overflow-scrolling: touch;
		width: 100%;
		padding-bottom: 3px;
	}
	.hab-heatmap-board {
		width: 100%;
		padding-bottom: 1px;
	}
	/* Compact strip heatmap — fixed-height pill cells stay short on wide screens. */
	.hab-heatmap-rows {
		display: flex;
		flex-direction: column;
		gap: 2px;
		width: 100%;
	}
	.hab-heatmap-col-head,
	.hab-heatmap-row {
		display: grid;
		grid-template-columns: 0.875rem repeat(var(--heatmap-weeks, 26), minmax(0, 1fr));
		gap: 2px;
		align-items: center;
		width: 100%;
	}
	.hab-heatmap-col-head {
		margin-bottom: 1px;
	}
	.hab-heatmap-col-lbl {
		font-size: var(--text-2xs);
		color: var(--tx3);
		text-align: left;
		line-height: 11px;
		white-space: nowrap;
		overflow: visible;
		padding-left: 1px;
		min-width: 0;
	}
	.hab-heatmap-row-lbl {
		width: 0.875rem;
		min-width: 0.875rem;
		max-width: 0.875rem;
		font-size: var(--text-2xs);
		color: var(--tx3);
		text-align: center;
		line-height: 11px;
		flex-shrink: 0;
	}
	.hab-heatmap-cell {
		width: 100%;
		min-width: 0;
		max-width: none;
		height: 11px;
		min-height: 11px;
		max-height: 11px;
		border-radius: var(--radius-pill);
		background-color: color-mix(in srgb, var(--bg2) 60%, transparent);
		transition: transform 0.12s ease, box-shadow 0.12s ease;
		cursor: pointer;
		border: none;
		padding: 0;
		font: inherit;
	}
	.hab-heatmap-cell--empty {
		background-color: transparent;
		border: 1px dashed color-mix(in srgb, var(--bd) 40%, transparent);
	}
	.hab-heatmap-cell--lvl-0 {
		background-color: color-mix(in srgb, var(--bg2) 60%, transparent);
	}
	.hab-heatmap-cell--lvl-1 {
		background-color: color-mix(in srgb, var(--g400) 18%, var(--bg2));
	}
	.hab-heatmap-cell--lvl-2 {
		background-color: color-mix(in srgb, var(--g400) 38%, var(--bg2));
	}
	.hab-heatmap-cell--lvl-3 {
		background-color: color-mix(in srgb, var(--g400) 65%, var(--bg2));
	}
	.hab-heatmap-cell--lvl-4 {
		background-color: var(--g400);
	}
	.hab-heatmap-cell:hover {
		transform: scale(1.08);
		box-shadow: 0 0 0 1px color-mix(in srgb, var(--g400) 25%, transparent);
	}
	.hab-heatmap-cell:focus-visible {
		outline: 2px solid var(--g400);
		outline-offset: 1px;
	}

	.hab-heatmap-legend {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		margin-top: 0;
		width: auto;
		flex-shrink: 0;
	}

	.hab-heatmap-legend-label {
		font-size: var(--text-2xs);
		color: var(--tx3);
		white-space: nowrap;
	}

	.hab-heatmap-legend-scale {
		display: flex;
		gap: 2px;
		align-items: center;
	}
	.hab-heatmap-legend-scale .hab-heatmap-cell {
		width: 9px;
		height: 9px;
		min-width: 9px;
		max-width: 9px;
		min-height: 9px;
		max-height: 9px;
		border-radius: var(--radius-pill);
		cursor: default;
		pointer-events: none;
	}

	.hab-completion-section {
		width: 100%;
		margin: 0;
	}

	/* z07b/s15d: keep heatmap + stat cards in one horizontal section —
	   these selectors are kept for reference but the completion row
	   HTML was replaced by the global hab-header in Phase 5. */
	.hab-completion-row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
		gap: var(--space-3);
		margin-bottom: var(--space-4);
		align-items: start;
	}

	/* ─── WaniKani card ─── */
	.wk-card {
		background: var(--bg3);
		border: 0.5px solid var(--bd);
		border-radius: var(--radius-card);
		padding: var(--space-3) var(--space-4);
		margin-bottom: var(--space-4);
	}
	.wk-card-head {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		margin-bottom: var(--space-2);
	}
	.wk-card-icon { font-size: 16px; }
	.wk-card-title {
		font-size: var(--text-sm);
		font-weight: 700;
		color: var(--tx);
	}
	.wk-card-level {
		font-size: var(--text-2xs);
		font-weight: 700;
		color: #fff;
		background: #a855f7;
		border-radius: var(--radius-md);
		padding: 1px 7px;
	}
	.wk-card-refresh {
		margin-left: auto;
		background: none;
		border: none;
		font-size: var(--text-base);
		color: var(--tx3);
		cursor: pointer;
		padding: 2px;
	}
	.wk-card-refresh:hover { color: var(--tx); }
	.wk-card-body { display: flex; flex-direction: column; gap: var(--space-2); }
	.wk-card-body--loading, .wk-card-body--empty, .wk-card-body--error {
		font-size: var(--text-sm);
		color: var(--tx3);
	}
	.wk-card-body--error { color: var(--a600); }
	.wk-stat-row {
		display: flex;
		gap: var(--space-4);
	}
	.wk-stat {
		display: flex;
		flex-direction: column;
		gap: 1px;
	}
	.wk-stat-val {
		font-family: var(--sf);
		font-size: 22px;
		font-weight: 400;
		letter-spacing: -0.02em;
		line-height: 1.1;
	}
	.wk-stat-val--lessons { color: #2563eb; }
	.wk-stat-val--reviews { color: #16a34a; }
	.wk-stat-val--next { color: var(--tx2); font-size: 16px; }
	.wk-stat-label {
		font-size: var(--text-xs);
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--tx3);
		font-weight: 600;
	}
	.wk-action-btn {
		display: inline-block;
		font-size: var(--text-sm);
		font-weight: 600;
		color: #fff;
		background: #16a34a;
		border-radius: var(--radius-sm);
		padding: var(--space-1-5) var(--space-3-5);
		text-decoration: none;
		text-align: center;
		align-self: flex-start;
	}
	.wk-action-btn:hover { background: #15803d; }
	.wk-action-btn--lessons { background: #2563eb; }
	.wk-action-btn--lessons:hover { background: #1d4ed8; }

	/* ─── WaniKani Progress view ────────────────────────────── */
	.wk-prog-card {
		padding: var(--space-3) var(--space-3);
		margin-bottom: var(--space-3);
	}
	.wk-prog-header {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		margin-bottom: var(--space-2);
		flex-wrap: wrap;
	}
	.wk-prog-icon { font-size: var(--text-base); }
	.wk-prog-title { font-size: var(--text-sm-md); font-weight: 600; }
	.wk-prog-user { font-size: var(--text-xs); color: var(--tx3); }
	.wk-prog-days { font-size: var(--text-xs); color: var(--tx3); margin-left: auto; }
	.wk-prog-dots {
		display: flex;
		flex-wrap: wrap;
		gap: 3px;
		margin-bottom: var(--space-2);
	}
	.wk-prog-dot {
		width: 10px;
		height: 10px;
		border-radius: var(--radius-sm);
		background: var(--b400);
		opacity: 0.35;
	}
	.wk-prog-dot--today { opacity: 1; outline: 2px solid var(--b400); }
	.wk-prog-dot--levelup { background: var(--g400); opacity: 0.9; }
	.wk-prog-levelups {
		display: flex;
		gap: var(--space-2);
		flex-wrap: wrap;
		margin-bottom: var(--space-2);
	}
	.wk-prog-levelup-badge {
		font-size: var(--text-xs);
		background: color-mix(in srgb, var(--g400) 15%, transparent);
		color: var(--g400);
		border-radius: var(--radius-sm);
		padding: var(--space-1) var(--space-1-5);
		font-weight: 600;
	}
	.wk-prog-stats {
		display: flex;
		gap: var(--space-3);
		font-size: var(--text-xs);
		color: var(--tx2);
		flex-wrap: wrap;
	}

	/* ─── Daily check-ins (tracker habits) ─────────────────── */
	.daily-checkins {
		background: var(--bg2);
		border: 1px solid var(--bd);
		border-radius: var(--radius-md);
		padding: var(--space-2-5) var(--space-3);
		margin-bottom: var(--space-4);
	}
	.daily-checkins-hdr {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		margin-bottom: var(--space-2);
	}
	.daily-checkins-label {
		font-size: var(--text-xs);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.6px;
		color: var(--tx2);
	}
	.daily-checkins-count {
		font-size: var(--text-xs);
		color: var(--tx3);
	}
	.daily-checkins-pills {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1-5);
	}
	.checkin-pill {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 5px var(--space-3);
		border-radius: var(--radius-2xl);
		border: 1.5px solid var(--bd);
		background: var(--bg);
		font-size: var(--text-sm);
		font-weight: 500;
		color: var(--tx2);
		cursor: pointer;
		transition: background 0.12s, border-color 0.12s, color 0.12s;
		font-family: inherit;
	}
	.checkin-pill:hover:not(:disabled) {
		border-color: var(--g400);
		color: var(--tx1);
	}
	.checkin-pill.done {
		background: var(--g50, #f0fdf4);
		border-color: var(--g400);
		color: var(--g600, #16a34a);
	}
	.checkin-pill.slipped {
		background: var(--r50, #fef2f2);
		border-color: var(--r400);
		color: var(--r600, #dc2626);
	}
	.checkin-pill:disabled { opacity: 0.45; cursor: default; }
	.checkin-pill-check {
		font-size: var(--text-2xs);
		font-weight: 700;
		color: var(--tx3);
		min-width: 10px;
		transition: color 0.12s;
	}
	.checkin-pill.done .checkin-pill-check {
		color: var(--g500, #22c55e);
	}
	.checkin-pill.slipped .checkin-pill-check {
		color: var(--r500, #ef4444);
	}
	.checkin-add-pill {
		display: inline-flex;
		align-items: center;
		padding: 5px var(--space-3);
		border-radius: var(--radius-2xl);
		border: 1.5px dashed var(--bd);
		background: transparent;
		font-size: var(--text-sm);
		color: var(--tx3);
		cursor: pointer;
		font-family: inherit;
		transition: border-color 0.12s, color 0.12s;
	}
	.checkin-add-pill:hover { border-color: var(--g400); color: var(--g400); }

	/* ─── Tracker form hints ────────────────────────────────── */
	.tracker-hint {
		font-size: var(--text-xs);
		color: var(--tx2);
		background: var(--bg2);
		border-radius: var(--radius-sm);
		padding: var(--space-1-5) var(--space-2-5);
		margin-bottom: var(--space-2);
		border: 1px solid var(--bd);
	}
	.field--checkin-toggle {
		margin-top: var(--space-2);
	}
	.field-error {
		display: block;
		font-size: var(--text-xs);
		color: var(--r400, #dc2626);
		margin-top: var(--space-1);
	}
	.checkin-toggle-label {
		display: flex;
		align-items: flex-start;
		gap: var(--space-2);
		font-size: var(--text-sm);
		color: var(--tx2);
		cursor: pointer;
		user-select: none;
		background: var(--bg2);
		border: 1px solid var(--bd);
		padding: var(--space-2) var(--space-3);
		border-radius: var(--radius-sm);
		font-family: inherit;
		text-align: left;
		width: 100%;
	}
	.checkin-toggle-label:hover {
		color: var(--tx1);
		border-color: var(--g400);
	}
	/* 6oz0: explanatory copy under the toggle so users know what
	   "quick check-in" means without having to dig through docs. */
	.checkin-toggle-text {
		display: flex;
		flex-direction: column;
		gap: var(--space-0-5);
	}
	.checkin-toggle-text strong {
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--tx);
	}
	.checkin-toggle-text small {
		font-size: var(--text-xs);
		color: var(--tx3);
		line-height: 1.4;
	}
	.checkin-toggle-pill {
		display: inline-flex;
		align-items: center;
		width: 32px;
		height: 18px;
		margin-top: 2px;
		border-radius: var(--radius-pill);
		background: var(--bd2, #ccc);
		border: 1.5px solid var(--bd2, #ccc);
		flex-shrink: 0;
		transition: background 0.15s, border-color 0.15s;
		position: relative;
	}
	.checkin-toggle-pill.on {
		background: var(--g400);
		border-color: var(--g400);
	}
	.checkin-toggle-thumb {
		position: absolute;
		left: var(--space-1);
		width: 12px;
		height: 12px;
		border-radius: 50%;
		background: white;
		transition: transform 0.15s;
		box-shadow: 0 1px 2px rgba(0,0,0,0.2);
	}
	.checkin-toggle-pill.on .checkin-toggle-thumb {
		transform: translateX(14px);
	}
	.tracker-suggestions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1-5);
		align-items: center;
	}
	.tracker-suggestions-lbl {
		font-size: var(--text-xs);
		color: var(--tx3);
		margin-right: 2px;
	}
	.tracker-sug-pill {
		padding: 3px 9px;
		border-radius: var(--radius-pill);
		border: 1px solid var(--bd);
		background: var(--bg);
		font-size: var(--text-xs);
		color: var(--tx2);
		cursor: pointer;
		font-family: inherit;
	}
	.tracker-sug-pill:hover { border-color: var(--g400); color: var(--tx1); }

	/* ─── Analytics Widgets ─── */
	.hab-analytics-card {
		padding: var(--space-3) var(--space-3);
		margin-bottom: var(--space-3);
	}
	.hab-chart-head {
		display: flex;
		flex-direction: column;
		gap: var(--space-0-5);
		margin-bottom: var(--space-2-5);
	}
	.hab-chart-sub {
		font-size: var(--text-xs);
		color: var(--tx3);
	}
	.hab-chart-body {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: var(--space-2);
		align-items: stretch;
	}
	.hab-chart-axis {
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		font-size: var(--text-2xs);
		color: var(--tx4);
		padding: var(--space-2) 0 var(--space-6) 0;
		min-width: var(--space-7);
		text-align: right;
	}
	.hab-trend-grid, .hab-dow-grid {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-1) 0 0 0;
	}
	.hab-trend-grid { grid-template-columns: repeat(4, 1fr); }
	.hab-dow-grid { grid-template-columns: repeat(7, 1fr); }
	.hab-chart-col {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-0-5);
	}
	.hab-chart-pct {
		font-size: var(--text-sm);
		font-weight: 700;
		color: var(--tx);
		line-height: 1;
		min-height: var(--text-sm);
	}
	.hab-chart-bar-bg {
		width: 100%;
		height: 96px;
		background: color-mix(in srgb, var(--bd) 25%, transparent);
		border-radius: var(--radius-sm);
		position: relative;
		display: flex;
		flex-direction: column;
		justify-content: flex-end;
		overflow: hidden;
	}
	.hab-chart-grid-line {
		position: absolute;
		left: 0;
		right: 0;
		height: 1px;
		background: color-mix(in srgb, var(--bd) 50%, transparent);
		pointer-events: none;
	}
	.hab-chart-grid-line--top { top: 0; }
	.hab-chart-grid-line--mid { top: 50%; border-top: 1px dashed color-mix(in srgb, var(--bd) 70%, transparent); background: transparent; height: 0; }
	.hab-chart-bar-fill {
		width: 100%;
		border-radius: var(--radius-sm);
		transition: height 0.3s ease;
		min-height: 4px;
		position: relative;
		z-index: 1;
	}
	.hab-chart-bar-fill--high { background: linear-gradient(180deg, var(--g500) 0%, var(--g400) 100%); }
	.hab-chart-bar-fill--mid { background: linear-gradient(180deg, var(--g400) 0%, var(--g300) 100%); }
	.hab-chart-bar-fill--low { background: linear-gradient(180deg, color-mix(in srgb, var(--g300) 70%, var(--bd)) 0%, color-mix(in srgb, var(--g300) 40%, var(--bd)) 100%); }
	.hab-chart-bar-fill--empty { background: var(--bd); }
	.hab-chart-meta {
		font-size: var(--text-2xs);
		color: var(--tx3);
		line-height: 1.1;
	}
	.hab-chart-change {
		font-size: var(--text-2xs);
		font-weight: 600;
		line-height: 1.1;
		color: var(--tx3);
	}
	.hab-chart-change--up { color: var(--g600, #16a34a); }
	.hab-chart-change--down { color: var(--r500, #ef4444); }
	.hab-chart-change--neutral { color: var(--tx4); }
	.hab-chart-label {
		font-size: var(--text-xs);
		color: var(--tx2);
		font-weight: 500;
	}
	.hab-chart-col--best .hab-chart-bar-bg {
		outline: 2px solid color-mix(in srgb, var(--g500) 60%, transparent);
		outline-offset: 1px;
	}
	.hab-chart-col--best .hab-chart-label {
		color: var(--g600, #16a34a);
		font-weight: 700;
	}
	.hab-chart-footnote {
		margin: var(--space-2) 0 0 0;
		font-size: var(--text-xs);
		color: var(--tx4);
		font-style: italic;
	}
	/* Streak Leaderboard */
	.hab-streaks-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}
	.hab-streak-row {
		display: grid;
		grid-template-columns: 1fr auto 1fr;
		align-items: center;
		gap: var(--space-2);
	}
	/* l6am: button-as-row styling — strip default <button> visuals so the
	   row reads as content, not a chunky button, but still respond to
	   keyboard focus and hover so it's discoverable. */
	.hab-streak-row--clickable {
		appearance: none;
		background: transparent;
		border: 0;
		padding: var(--space-1) var(--space-1-5);
		margin: 0 calc(var(--space-1-5) * -1);
		border-radius: var(--radius-sm);
		text-align: left;
		cursor: pointer;
		font: inherit;
		color: inherit;
		width: calc(100% + var(--space-3));
		transition: background 0.12s;
	}
	.hab-streak-row--clickable:hover,
	.hab-streak-row--clickable:focus-visible {
		background: var(--bg2);
	}
	.hab-streak-row--clickable:focus-visible {
		outline: 2px solid var(--g400);
		outline-offset: -2px;
	}
	.hab-streak-heatmap-row {
		appearance: none;
		background: transparent;
		border: 0;
		padding: var(--space-1) var(--space-1-5);
		margin: 0 calc(var(--space-1-5) * -1);
		border-radius: var(--radius-sm);
		text-align: left;
		cursor: pointer;
		font: inherit;
		color: inherit;
		display: block;
		width: calc(100% + var(--space-3));
		transition: background 0.12s;
	}
	.hab-streak-heatmap-row:hover,
	.hab-streak-heatmap-row:focus-visible {
		background: var(--bg2);
	}
	.hab-streak-heatmap-row:focus-visible {
		outline: 2px solid var(--g400);
		outline-offset: -2px;
	}
	.hab-streak-info {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.hab-streak-name {
		font-size: var(--text-sm);
		font-weight: 500;
		color: var(--tx);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.hab-streak-meta {
		font-size: var(--text-xs);
		color: var(--tx3);
	}
.hab-streak-badge {
		font-size: var(--text-sm);
		font-weight: 600;
		padding: var(--space-1) var(--space-1-5);
		border-radius: var(--radius-sm);
		background: var(--bg3);
		color: var(--tx2);
		min-width: 50px;
		text-align: center;
		transition: all 0.2s ease;
		white-space: nowrap;
	}
	.hab-streak-badge--fire {
		background: var(--r50);
		color: var(--r600);
		font-weight: 700;
	}
	.hab-streak-badge--warm {
		background: var(--y50);
		color: var(--y600);
	}
	.hab-streak-bar-bg {
		height: 6px;
		background: var(--bd);
		border-radius: var(--radius-pill);
		overflow: hidden;
	}
	.hab-streak-bar-fill {
		height: 100%;
		background: linear-gradient(90deg, var(--g400), var(--g500));
		border-radius: var(--radius-pill);
		transition: width 0.3s ease;
	}
	
	/* Streaks Container (side by side) */
	.hab-streaks-container {
		display: flex;
		gap: var(--space-3);
		margin-bottom: var(--space-3);
		flex-wrap: wrap;
	}
	.hab-streaks-container > .card {
		flex: 1;
		min-width: 300px;
	}
	@media (max-width: 768px) {
		.hab-streaks-container {
			flex-direction: column;
		}
		.hab-streaks-container > .card {
			min-width: 100%;
		}
	}
	
	.hab-all-btn:focus-visible {
box-shadow: 0 0 0 2px var(--bg), 0 0 0 4px var(--g400);
outline: none;
}

/* Phase 2 kit — Habits header */

/* ─── Phase 5: Habits header ─── */
.hab-header {
	padding: var(--space-2) var(--space-3) var(--space-2-5);
	margin-bottom: 0;
}
.hab-header-inner {
	display: grid;
	grid-template-columns: minmax(0, 0.38fr) minmax(0, 1fr);
	gap: var(--space-2);
	align-items: center;
}
.hab-header-summary {
	display: flex;
	align-items: center;
	gap: var(--space-1-5);
	min-width: 0;
}
.hab-header-copy {
	display: flex;
	flex-direction: column;
	gap: 1px;
	min-width: 0;
}
.hab-header-kicker {
	font-size: var(--text-2xs);
	letter-spacing: 0.12em;
	text-transform: uppercase;
	font-weight: 700;
	color: var(--tx3);
	line-height: 1.1;
}
.hab-header-title-line {
	display: flex;
	align-items: baseline;
	gap: var(--space-1);
	min-width: 0;
}
.hab-h1 {
	font-size: var(--text-base);
	font-weight: 500;
	letter-spacing: -0.01em;
	color: var(--tx);
	margin: 0;
	line-height: 1.15;
}
.hab-sub {
	font-size: var(--text-2xs);
	color: var(--tx2);
	font-style: italic;
	font-weight: 400;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}
.hab-donut-center {
	display: flex;
	align-items: baseline;
	gap: 1px;
	flex-shrink: 0;
}
.hab-header-heatmap {
	display: flex;
	flex-direction: column;
	gap: var(--space-1);
	overflow: visible;
	min-width: 0;
}
.hab-heatmap-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--space-1-5);
	flex-wrap: nowrap;
	min-height: 14px;
	margin: 0;
}
@media (max-width: 768px) {
	.hab-header-inner { grid-template-columns: 1fr; }
	.hab-view-toolbar { flex-wrap: wrap; }
}

/* ─── Phase 5: Habit rows ─── */
.hb-rows-wrap {
	padding: 0;
	margin-bottom: var(--space-2);
	overflow: visible;
}
.hb-row {
	display: grid;
	grid-template-columns: auto 1fr 110px 80px 100px 40px 64px;
	gap: var(--space-4);
	align-items: center;
	padding: var(--space-3-5) var(--space-4-5);
	background: transparent;
	border-bottom: 0.5px solid var(--bd);
	transition: background 0.12s ease;
}
.hb-row:last-child { border-bottom: none; }
.hb-row:hover { background: var(--bg2); }
.hb-row-info {
	min-width: 0;
	display: flex;
	flex-direction: column;
	gap: 2px;
}
.hb-row-name {
	font-size: var(--text-sm-md);
	font-weight: 500;
	color: var(--tx);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.hb-row-name--done {
	color: var(--tx3);
	text-decoration: line-through;
}
.hb-row-cat {
	font-size: var(--text-2xs);
	color: var(--tx3);
	margin-top: 2px;
	display: flex;
	align-items: center;
	gap: var(--space-1);
}
.hb-row-streak { display: flex; flex-direction: column; gap: 3px; }
.hb-row-streak-label { font-size: var(--text-2xs); color: var(--tx3); }
.hb-row-streak-num {
	font-size: var(--text-xl);
	font-weight: 600;
	color: var(--tx);
	line-height: 1;
}
.hb-row-streak-unit {
	font-size: var(--text-xs);
	color: var(--tx3);
	margin-left: 1px;
}
.hb-row-freq { display: flex; align-items: center; }
.hb-row-note { grid-column: 1 / -1; }
@media (max-width: 640px) {
	.hb-row {
		grid-template-columns: auto 1fr auto auto;
	}
	.hb-row-streak { display: none; }
	.hb-row :global(.sparkline) { display: none; }
}

/* All-tab habit rows (batch-164, matches V2 HabitRow grid) */
.hab-all-row {
	display: grid;
	grid-template-columns: 8px 1fr 120px 100px 80px auto;
	gap: var(--space-3);
	align-items: center;
	text-align: left;
	cursor: default;
}
.hab-all-name-col {
	display: flex;
	flex-direction: column;
	align-items: flex-start;
	gap: 2px;
	min-width: 0;
	border: none;
	background: none;
	padding: 0;
	cursor: pointer;
	font: inherit;
	color: inherit;
	text-align: left;
}
.hab-all-name-col:focus-visible {
	outline: 2px solid var(--g400);
	outline-offset: 2px;
	border-radius: var(--radius-sm);
}
.hab-all-name-line {
	display: flex;
	align-items: center;
	gap: var(--space-2);
	min-width: 0;
	width: 100%;
}
.hab-all-name {
	font-size: var(--text-sm-md);
	font-weight: 600;
	color: var(--tx);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.hab-all-meta {
	font-size: var(--text-2xs);
	color: var(--tx3);
}
.hab-all-avoid {
	background: var(--r50);
	color: var(--r600);
	text-transform: uppercase;
	letter-spacing: var(--space-0-75);
	font-size: var(--text-2xs);
	padding: var(--space-0-5) var(--space-1-5);
	border-radius: var(--radius-sm);
}
.habit-sparkline {
	flex-shrink: 0;
	display: block;
}
.habit-stat {
	display: flex;
	flex-direction: column;
	align-items: flex-end;
	min-width: 44px;
}
.habit-stat-value {
	font-size: var(--text-lg);
	font-weight: 700;
	line-height: 1;
}
.habit-stat-label {
	font-size: 9px;
	font-weight: 700;
	letter-spacing: 0.1em;
	text-transform: uppercase;
	color: var(--tx3);
	margin-top: 2px;
}
.hab-all-row-actions {
	display: flex;
	gap: 2px;
	align-items: center;
	justify-content: flex-end;
}
@media (max-width: 768px) {
	.hab-all-row {
		grid-template-columns: auto 1fr 80px;
		grid-template-rows: auto auto;
	}
	.habit-sparkline {
		grid-column: 2 / -1;
		justify-self: end;
	}
	.habit-stat,
	.hab-all-row-actions {
		display: none;
	}
}

/* Phase 5B-B — habit form modal + log filter select */
.habit-form {
	display: flex;
	flex-direction: column;
	gap: var(--space-3);
}
.habit-form .field {
	margin: 0;
}
.habit-alllog-bar {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: var(--space-2);
	margin-bottom: var(--space-2);
}
.habit-alllog-search {
	flex: 1 1 12rem;
	min-width: 0;
}

/* All-view list rhythm */
.hab-all-row-marker {
	display: block;
	width: 8px;
	height: 8px;
	min-width: 8px;
	min-height: 8px;
	border: none;
	border-radius: 50%;
	flex-shrink: 0;
	align-self: center;
	justify-self: center;
	background: var(--tx3);
	box-sizing: border-box;
	pointer-events: none;
}
.hab-all-row-marker--break {
	background: var(--r400);
}
.hab-all-row-marker--checkin {
	background: var(--b400);
}
.habit-form :global(.select) {
	background-size: 12px 8px;
}

.habits-archive-bar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--space-3);
	margin-bottom: var(--space-3);
	padding: var(--space-2-5) var(--space-4);
	background: color-mix(in srgb, var(--g400) 8%, var(--bg3));
	border: 1px solid color-mix(in srgb, var(--g400) 24%, var(--bd));
}
.habits-archive-bar__text {
	font-size: var(--text-sm);
	line-height: var(--lh-snug);
	color: var(--tx2);
}
.habits-archive-bar__undo {
	flex-shrink: 0;
	font-weight: 600;
	color: var(--tx);
}
.habits-archive-modal__copy {
	margin: 0;
	font-size: var(--text-sm);
	line-height: 1.5;
	color: var(--tx2);
}
.hab-archive-btn {
	flex-shrink: 0;
	height: 24px;
	padding: 0 var(--space-2);
	border: 0.5px solid color-mix(in srgb, var(--bd) 75%, transparent);
	border-radius: var(--radius-pill);
	background: color-mix(in srgb, var(--bg2) 55%, var(--bg3));
	color: var(--tx2);
	font-size: var(--text-xs);
	font-weight: 600;
	line-height: 1;
	cursor: pointer;
	white-space: nowrap;
	transition:
		background 0.12s ease,
		border-color 0.12s ease,
		color 0.12s ease;
}
.hab-archive-btn:hover {
	background: color-mix(in srgb, var(--o50) 40%, var(--bg2));
	border-color: color-mix(in srgb, var(--o400) 35%, var(--bd));
	color: var(--tx1);
}
.hab-archive-btn:focus-visible {
	outline: 2px solid var(--g400);
	outline-offset: 2px;
}
.hab-archive-btn--row {
	height: 32px;
	padding: 0 var(--space-2-5);
}
.hb-row-actions {
	display: flex;
	gap: 2px;
	align-items: center;
	margin-left: var(--space-1);
}
.habits-archived-panel {
	margin-top: var(--space-4);
	margin-bottom: var(--space-2);
	padding: 0;
	overflow: hidden;
	border: 0.5px solid color-mix(in srgb, var(--bd) 50%, transparent);
	border-radius: var(--radius-md);
	background: color-mix(in srgb, var(--bg3) 88%, var(--bg2) 12%);
	box-shadow:
		inset 0 1px 0 color-mix(in srgb, var(--tx) 5%, transparent),
		0 2px 12px color-mix(in srgb, var(--tx) 4%, transparent);
}
.habits-archived-panel__head {
	padding: var(--space-2-5) var(--space-3-5);
	border-bottom: 0.5px solid color-mix(in srgb, var(--bd) 35%, transparent);
	background: color-mix(in srgb, var(--bg2) 28%, transparent);
}
.habits-archived-panel__title {
	font-size: var(--text-sm);
	font-weight: 600;
	color: var(--tx2);
}
.habits-archived-panel__body {
	padding: var(--space-2-5) var(--space-3-5) var(--space-3);
}
.habits-archived-panel__hint {
	margin: 0 0 var(--space-2-5);
	font-size: var(--text-2xs);
	line-height: 1.4;
	color: var(--tx3);
}
.habits-archived-panel__list {
	display: flex;
	flex-direction: column;
	gap: var(--space-1-5);
}
.habits-archived-panel__row {
	display: flex;
	align-items: center;
	gap: var(--space-2);
	padding: var(--space-2) var(--space-2-5);
	border-radius: var(--radius-sm);
	border: 0.5px solid color-mix(in srgb, var(--bd) 32%, transparent);
	background: color-mix(in srgb, var(--bg2) 35%, transparent);
}
.habits-archived-panel__name {
	flex: 1;
	min-width: 0;
	font-size: var(--text-sm);
	font-weight: 500;
	color: var(--tx);
}
.habits-archived-panel__restore {
	appearance: none;
	-webkit-appearance: none;
	flex-shrink: 0;
	margin: 0;
	padding: var(--space-1) var(--space-2);
	border: 0.5px solid color-mix(in srgb, var(--bd) 45%, transparent);
	border-radius: var(--radius-sm);
	background: color-mix(in srgb, var(--bg3) 75%, transparent);
	font-family: inherit;
	font-size: var(--text-2xs);
	font-weight: 600;
	line-height: 1.35;
	color: var(--tx2);
	cursor: pointer;
	white-space: nowrap;
}
.habits-archived-panel__restore:hover {
	color: var(--tx);
	border-color: color-mix(in srgb, var(--g400) 35%, var(--bd));
}
.habits-archived-panel__restore:focus-visible {
	outline: 2px solid color-mix(in srgb, var(--g400) 55%, transparent);
	outline-offset: 2px;
}

.hab-all-list {
	padding-top: 0;
}
.hab-all-cat-section {
	margin-bottom: var(--space-3);
}
.hab-all-cat-section:last-child {
	margin-bottom: 0;
}
.hab-all-row--checkin {
	grid-template-columns: 8px 1fr auto;
	cursor: default;
}
@media (max-width: 768px) {
	.hab-all-row--checkin {
		grid-template-columns: 8px 1fr auto;
	}
	.hab-all-row--checkin .hab-all-row-actions {
		display: flex;
	}
}
</style>
