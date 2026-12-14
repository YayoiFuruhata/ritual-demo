<script lang="ts">
import { onMount } from 'svelte';
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { appState } from '$lib/stores';
import type { Habit, Goal, Person } from '$lib/types/domain';
import {
	normalizeGoalRecord,
	toggleGoalRecordCompletion,
	setSubtaskWontDo,
	setGoalWontDo,
	restoreSubtaskInGoal,
	restoreGoal,
	type GoalRecord
} from '$lib/features/goals';
import SummaryInbox from '$lib/components/SummaryInbox.svelte';
import ChecklistWidget from '$lib/components/ChecklistWidget.svelte';
import Card from '$lib/components/ui/Card.svelte';
import Stat from '$lib/components/ui/Stat.svelte';
import Chip from '$lib/components/ui/Chip.svelte';
import PageTitle from '$lib/components/ui/PageTitle.svelte';
import EmojiMood from '$lib/components/ui/EmojiMood.svelte';
import Button from '$lib/components/ui/Button.svelte';
import CardHead from '$lib/components/ui/CardHead.svelte';
import Avatar from '$lib/components/ui/Avatar.svelte';
import Donut from '$lib/components/ui/Donut.svelte';
import Sparkline from '$lib/components/ui/Sparkline.svelte';
import SectionLabel from '$lib/components/ui/SectionLabel.svelte';
import { CAREER_ENABLED } from '$lib/utils/feature-flags';

const MOOD_MAP: Record<number, { e: string; lb: string; c: string }> = {
	1: { e: '😢', lb: 'Very low', c: '#c0392b' },
	2: { e: '😔', lb: 'Low', c: '#e67e22' },
	3: { e: '😐', lb: 'Okay', c: '#7f8c8d' },
	4: { e: '🙂', lb: 'Good', c: '#27ae60' },
	5: { e: '😊', lb: 'Great', c: '#2980b9' }
};

interface NewsItem {
	title: string;
	link?: string;
	source?: string;
	summary?: string;
}

interface NewsState {
	us: NewsItem[];
	ai: NewsItem[];
	jp: NewsItem[];
	breaking: NewsItem[];
	fetchedAt: string;
	date: string;
}

const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; })();
const now = new Date();
now.setHours(0, 0, 0, 0);
const SUMMARY_ALERT_STORAGE_KEY = `ritual_summary_alerts_dismissed_${today}`;

type SummaryAlertKind = 'current' | 'start' | 'deadline';
type SummaryAlertState = Record<SummaryAlertKind, boolean>;

const hour = new Date().getHours();
function greet(): string {
	return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

const habits = $derived(appState.habits ?? []);
const logs = $derived((appState.logs as unknown as Record<string, Record<string, unknown>>) ?? {});

// Determines if a habit is scheduled for a given date, handling custom and archived cases.
// eczz: previously the default branch returned false, so habits with
// freq: 'weekly' (e.g. workout 3×/wk) or 'monthly' (e.g. budget review)
// silently disappeared from "Today's habits" on the home tab. Habits
// page treats those as "show every day until the weekly/monthly count
// is hit"; mirror that behaviour here so weekly/monthly habits surface
// daily on Summary too.
function isScheduled(habit: Habit, date: Date): boolean {
	const dayOfWeek = date.getDay();
	if (habit.archived) return false;
	switch (habit.freq) {
		case 'daily': return true;
		case 'weekdays': return dayOfWeek >= 1 && dayOfWeek <= 5;
		case 'weekends': return dayOfWeek === 0 || dayOfWeek === 6;
		case 'custom': return habit.days?.includes(dayOfWeek) ?? false;
		case 'weekly': return true;
		case 'monthly': return true;
		default: return true;
	}
}

const sched = $derived(habits.filter((h) => isScheduled(h, now)));
const schedHabits = $derived(sched.filter(h => h.quickCheckin !== true));
const schedCheckins = $derived(sched.filter(h => h.quickCheckin === true));

const done = $derived(
	schedHabits.filter((h) => {
		const e = logs[today]?.[h.id];
		if (h.type === 'break') return e === 'kept';
		return !!e;
	}).length
);

// Computes current streak for a habit, skipping unscheduled days and handling 'break' type
function streak(h: Habit): number {
	let count = 0;
	let skipped = 0;
	const d = new Date();
	d.setHours(0, 0, 0, 0);
	while (count < 365 && skipped < 730) {
		const k = d.toISOString().slice(0, 10);
		if (!isScheduled(h, d)) { d.setDate(d.getDate() - 1); skipped++; continue; }
		const e = logs[k]?.[h.id];
		const isDone = h.type === 'break' ? e === 'kept' : !!e;
		if (!isDone) break;
		count++;
		d.setDate(d.getDate() - 1);
	}
	return count;
}

function daysAgoLabel(days: number): string {
	if (days <= 0) return 'today';
	if (days === 1) return 'yesterday';
	return `${days}d ago`;
}

function habitLastContext(h: Habit): string {
	const now = new Date();
	now.setHours(0, 0, 0, 0);
	let skipped = 0;
	if (h.type === 'break') {
		// wtbi: for avoid habits, surface how long we've been "clean"
		// since the most recent slip, or current avoid streak if there has
		// been no slip logged yet.
		const avoidStreak = streak(h);
		while (skipped < 730) {
			const k = now.toISOString().slice(0, 10);
			const e = logs[k]?.[h.id];
			if (e === 'broke') {
				const days = Math.floor((Date.now() - new Date(`${k}T12:00:00`).getTime()) / 86400000);
				return `last slip ${daysAgoLabel(Math.max(0, days))}`;
			}
			now.setDate(now.getDate() - 1);
			skipped++;
		}
		return avoidStreak > 0 ? `avoiding ${avoidStreak}d` : 'no slips logged';
	}
	while (skipped < 730) {
		const k = now.toISOString().slice(0, 10);
		const e = logs[k]?.[h.id];
		if (e) {
			const days = Math.floor((Date.now() - new Date(`${k}T12:00:00`).getTime()) / 86400000);
			return `last done ${daysAgoLabel(Math.max(0, days))}`;
		}
		now.setDate(now.getDate() - 1);
		skipped++;
	}
	return 'not done yet';
}

const bestStreak = $derived(habits.reduce((max, h) => { const s = streak(h); return s > max ? s : max; }, 0));

const goals = $derived(appState.goals ?? []);

interface Subtask {
	id?: string;
	name?: string;
	text?: string;
	done?: boolean;
	status?: string;
	deadline?: string;
	subtasks?: Subtask[];
}

interface UrgTask { g: Goal; s: Subtask; parent: Subtask | null; dl: number; deadline: string; }

function daysLeft(dateStr: string | null): number | null {
	if (!dateStr) return null;
	return Math.floor((new Date(dateStr + 'T12:00:00').getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

// Flattens nested subtasks for a goal to simplify deadline and status checks
function flattenSubtasks(goal: Goal): Array<{ task: Subtask; parent: Subtask | null }> {
	const result: Array<{ task: Subtask; parent: Subtask | null }> = [];
	function walk(subtasks: Subtask[], parent: Subtask | null = null) {
		for (const st of subtasks ?? []) {
			result.push({ task: st, parent });
			if (st.subtasks?.length) walk(st.subtasks, st);
		}
	}
	walk(goal.subtasks ?? []);
	return result;
}

function subtaskLabel(task: Subtask): string {
	return task.name || task.text || '';
}

function subtaskDone(task: Subtask): boolean {
	return task.done === true || task.status === 'done';
}

function subtaskWontDo(task: Subtask): boolean {
	return task.status === 'wont_do';
}

// Derives urgent tasks with deadlines in the next 3 days for planner highlighting
const urgTasks = $derived.by(() => {
	const tasks: UrgTask[] = [];
	for (const g of goals) {
		if (g.wontDo) continue;
		for (const x of flattenSubtasks(g)) {
			const st = x.task;
			if (subtaskDone(st) || subtaskWontDo(st)) continue;
			const dlSrc = st.deadline || g.deadline || null;
			const dl = daysLeft(dlSrc);
			if (dl !== null && dl <= 3 && dlSrc) {
				tasks.push({ g, s: st, parent: x.parent || null, dl, deadline: dlSrc });
			}
		}
	}
	tasks.sort((a, b) => {
		const aDone = subtaskDone(a.s) ? 1 : 0;
		const bDone = subtaskDone(b.s) ? 1 : 0;
		if (aDone !== bDone) return aDone - bDone;
		return a.dl !== b.dl ? a.dl - b.dl : subtaskLabel(a.s).localeCompare(subtaskLabel(b.s));
	});
	return tasks;
});

const orderedUrgTasks = $derived.by(() => {
	if (Object.keys(taskOrderOverride).length === 0) return urgTasks;
	
	const sorted = [...urgTasks].sort((a, b) => {
		const aKey = `${a.g.id}:${a.s.id || subtaskLabel(a.s)}`;
		const bKey = `${b.g.id}:${b.s.id || subtaskLabel(b.s)}`;
		const aIdx = taskOrderOverride[aKey] ?? urgTasks.indexOf(a);
		const bIdx = taskOrderOverride[bKey] ?? urgTasks.indexOf(b);
		return aIdx - bIdx;
	});
	return sorted;
});

type GoalsDueSoonItem =
	| { kind: 'subtask'; g: Goal; s: Subtask; dl: number; deadline: string }
	| { kind: 'goal'; g: Goal; dl: number; deadline: string };

/** Goals Due Soon widget: prefer due subtasks; parent goals only when they have no subtasks. */
const goalsDueSoonItems = $derived.by((): GoalsDueSoonItem[] => {
	const items: GoalsDueSoonItem[] = [];
	for (const g of goals) {
		if (g.done || g.wontDo) continue;
		let hasDueSubtask = false;
		for (const x of flattenSubtasks(g)) {
			const st = x.task;
			if (subtaskDone(st) || subtaskWontDo(st)) continue;
			const dlSrc = st.deadline || g.deadline || null;
			const dl = daysLeft(dlSrc);
			if (dl !== null && dlSrc && dl <= 7) {
				hasDueSubtask = true;
				items.push({ kind: 'subtask', g, s: st, dl, deadline: dlSrc });
			}
		}
		const goalDlSrc = g.deadline || null;
		const goalDl = daysLeft(goalDlSrc);
		const noSubtasks = !(g.subtasks?.length);
		if (!hasDueSubtask && noSubtasks && goalDlSrc && goalDl !== null && goalDl <= 7) {
			items.push({ kind: 'goal', g, dl: goalDl, deadline: goalDlSrc });
		}
	}
	items.sort((a, b) => {
		if (a.dl !== b.dl) return a.dl - b.dl;
		if (a.kind === 'subtask' && b.kind === 'subtask') {
			return subtaskLabel(a.s).localeCompare(subtaskLabel(b.s));
		}
		return (a.g.name ?? '').localeCompare(b.g.name ?? '');
	});
	return items;
});

const moodLog = $derived(appState.mood ?? {});
const tm = $derived(moodLog[today] as any);
const mm = $derived.by(() => {
	if (!tm || !tm.overall) return null;
	return MOOD_MAP[tm.overall];
});

const applications = $derived(appState.applications ?? []);
const interestedJobs = $derived(appState.interestedJobs ?? []);

const pipelineActive = $derived(applications.filter((a) =>
	a.status !== 'rejected' && a.status !== 'withdrawn' && a.status !== 'ghosted'
).length);

const completionPct = $derived(schedHabits.length ? Math.round((done / schedHabits.length) * 100) : 0);

// ─── Unified calendar (next 14 days) ─────────────────────────────────────────
interface CalendarEvent {
	type: 'habit' | 'task' | 'career' | 'social';
	label: string;
	detail?: string;
	done?: boolean;
	goalId?: string;
	personId?: string;
}

type CalendarDay = { date: Date; dateKey: string; dayLabel: string; events: CalendarEvent[] };

// Builds a unified calendar view (habits, tasks, career, birthdays) for the next 14 days
const unifiedCalendar = $derived.by((): CalendarDay[] => {
	const days: CalendarDay[] = [];
	const today = new Date();
	today.setHours(0, 0, 0, 0);
	const daysSinceMonday = (today.getDay() + 6) % 7;
	const cursor = new Date(today);
	// aj17: start from Monday of current week so early-week "past" items
	// (deadlines, birthdays, logged sessions) are still visible in Summary.
	cursor.setDate(cursor.getDate() - daysSinceMonday);
	const totalDays = daysSinceMonday + 15; // rest of this week + next 14 days

	for (let i = 0; i < totalDays; i++) {
		const date = new Date(cursor);
		const dateKey = date.toISOString().slice(0, 10);
		const offsetFromToday = i - daysSinceMonday;
		const dayLabel = offsetFromToday === 0 ? 'Today' : offsetFromToday === 1 ? 'Tomorrow' : date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
		const events: CalendarEvent[] = [];
		
		// 1. Habits due today/past (only for today/past — future days are repetitive noise)
		if (offsetFromToday <= 0) {
			const dayHabits = habits.filter((h) => isScheduled(h, date));
			if (dayHabits.length > 0) {
				const doneCount = dayHabits.filter((h) => {
					const e = logs[dateKey]?.[h.id];
					return h.type === 'break' ? e === 'kept' : !!e;
				}).length;
				events.push({
					type: 'habit',
					label: `${doneCount}/${dayHabits.length} habits`,
					detail: doneCount === dayHabits.length ? 'All done!' : `${dayHabits.length - doneCount} remaining`,
					done: doneCount === dayHabits.length && dayHabits.length > 0
				});
			}
		}
		
		// 2. Tasks/goals with deadlines
		const dayTasks = (appState.goals ?? []).flatMap((g: Goal) => {
			const collect: { text: string; done: boolean; goalId: string; goalName: string }[] = [];
			let hasSubtaskDueToday = false;
			const walk = (subs: Subtask[]) => {
				for (const s of subs ?? []) {
					if (s.deadline === dateKey) {
						hasSubtaskDueToday = true;
						collect.push({
							text: subtaskLabel(s) || g.name,
							done: subtaskDone(s),
							goalId: g.id,
							goalName: g.name
						});
					}
					if (s.subtasks?.length) walk(s.subtasks);
				}
			};
			walk(g.subtasks || []);
			if (g.deadline === dateKey && !hasSubtaskDueToday) {
				collect.push({ text: g.name, done: g.done, goalId: g.id, goalName: g.name });
			}
			return collect;
		});
		dayTasks.forEach((t) => {
			// Show goal name as detail context when the label is a subtask (not the goal itself)
			const detail = t.text !== t.goalName ? t.goalName : undefined;
			events.push({ type: 'task', label: t.text, detail, done: t.done, goalId: t.goalId });
		});
		
		// 3. Career follow-ups
		interface Application {
			followUpDate?: string;
			status?: string;
			company?: string;
			role?: string;
		}
		if (CAREER_ENABLED) {
			(applications as Application[]).forEach((a) => {
				if (a.followUpDate === dateKey && a.status !== 'rejected' && a.status !== 'withdrawn') {
					events.push({ type: 'career', label: `Follow up: ${a.company}`, detail: a.role });
				}
			});
		}
		
		// 4. Birthdays (within 14 days)
		const mmdd = dateKey.slice(5); // "MM-DD"
		interface PersonWithBirthday {
			id?: string;
			name?: string;
			birthday?: string;
		}
		(peopleArr as PersonWithBirthday[]).forEach((p) => {
			if (!p.birthday) return;
			// Handle both YYYY-MM-DD and MM-DD formats
			const bday = p.birthday.length === 10 ? p.birthday.slice(5) : p.birthday;
			if (bday === mmdd) {
				events.push({ type: 'social', label: `🎂 ${p.name}'s birthday`, personId: p.id });
			}
		});
		
		// 5. Logged social sessions (with notes/title only)
		const daySessions = (socialLogs[dateKey] ?? []).filter((s) => s.note?.trim() || (s.people ?? []).length > 0);
		daySessions.forEach((session) => {
			const peopleList = (session.people ?? [])
				.map((personId: string) => {
					const person = (peopleArr as Person[]).find((p) => p.id === personId);
					return person?.name || personId;
				})
				.join(', ');
			events.push({
				type: 'social',
				label: session.note || peopleList,
				detail: peopleList && session.note ? peopleList : undefined,
				done: false
			});
		});
		
		// Only include days with events
		if (events.length > 0) {
			days.push({ date, dateKey, dayLabel, events });
		}
		
		cursor.setDate(cursor.getDate() + 1);
	}
	
	return days;
});

const hasCalendarEvents = $derived(unifiedCalendar.length > 0);
let calendarExpanded = $state(true);
let dismissedSummaryAlerts = $state<SummaryAlertState>({ current: false, start: false, deadline: false });
let draggedTaskIndex = $state<number | null>(null);
let taskOrderOverride = $state<Record<string, number>>({});

function dismissSummaryAlert(kind: SummaryAlertKind): void {
	dismissedSummaryAlerts = { ...dismissedSummaryAlerts, [kind]: true };
	localStorage.setItem(SUMMARY_ALERT_STORAGE_KEY, JSON.stringify(dismissedSummaryAlerts));
}

function handleTaskDragStart(index: number): void {
	draggedTaskIndex = index;
}

function handleTaskDragOver(e: DragEvent): void {
	e.preventDefault();
	e.dataTransfer!.dropEffect = 'move';
}

function handleTaskDrop(toIndex: number): void {
	if (draggedTaskIndex === null || draggedTaskIndex === toIndex) return;
	
	const reordered = [...urgTasks];
	const [dragged] = reordered.splice(draggedTaskIndex, 1);
	reordered.splice(toIndex, 0, dragged);
	
	// Build override map: store new positions
	const newOverride: Record<string, number> = {};
	reordered.forEach((task, idx) => {
		const key = `${task.g.id}:${task.s.id || subtaskLabel(task.s)}`;
		newOverride[key] = idx;
	});
	taskOrderOverride = newOverride;
	draggedTaskIndex = null;
}

// Toggle due soon task completion — normalize first (legacy localStorage may omit nested subtasks arrays)
function toggleDueSoonTask(goalId: string, subtaskId: string): void {
	const goals = (appState.goals ?? []) as GoalRecord[];
	const goalIdx = goals.findIndex((g) => g.id === goalId);
	if (goalIdx < 0) return;

	const updatedGoal = toggleGoalRecordCompletion(normalizeGoalRecord(goals[goalIdx]), subtaskId);
	const newGoals = [...goals];
	newGoals[goalIdx] = updatedGoal;
	appState.goals = newGoals;
}

function toggleDueSoonGoal(goalId: string): void {
	const goalList = (appState.goals ?? []) as GoalRecord[];
	const goalIdx = goalList.findIndex((g) => g.id === goalId);
	if (goalIdx < 0) return;
	const updatedGoal = toggleGoalRecordCompletion(normalizeGoalRecord(goalList[goalIdx]), goalId);
	const newGoals = [...goalList];
	newGoals[goalIdx] = updatedGoal;
	appState.goals = newGoals;
}

type GoalsDueSoonUndo = {
	kind: 'subtask' | 'goal';
	goalId: string;
	subtaskId?: string;
	label: string;
	action: 'complete' | 'wont_do';
};

let goalsDueSoonUndo = $state<GoalsDueSoonUndo | null>(null);
let goalsDueSoonUndoTimer = $state<ReturnType<typeof setTimeout> | null>(null);

function pushGoalsDueSoonUndo(entry: GoalsDueSoonUndo): void {
	if (goalsDueSoonUndoTimer) clearTimeout(goalsDueSoonUndoTimer);
	goalsDueSoonUndo = entry;
	goalsDueSoonUndoTimer = setTimeout(() => {
		goalsDueSoonUndo = null;
		goalsDueSoonUndoTimer = null;
	}, 8000);
}

function clearGoalsDueSoonUndo(): void {
	goalsDueSoonUndo = null;
	if (goalsDueSoonUndoTimer) {
		clearTimeout(goalsDueSoonUndoTimer);
		goalsDueSoonUndoTimer = null;
	}
}

function dueSoonItemLabel(item: GoalsDueSoonItem): string {
	const name = item.kind === 'subtask' ? subtaskLabel(item.s) : (item.g.name ?? 'Goal');
	return item.kind === 'subtask' && item.g.name ? `${name} · ${item.g.name}` : name;
}

function checkOffDueSoonItem(item: GoalsDueSoonItem): void {
	const label = dueSoonItemLabel(item);
	if (item.kind === 'subtask') {
		toggleDueSoonTask(item.g.id ?? '', item.s.id ?? '');
		pushGoalsDueSoonUndo({
			kind: 'subtask',
			goalId: item.g.id ?? '',
			subtaskId: item.s.id ?? '',
			label,
			action: 'complete'
		});
	} else {
		toggleDueSoonGoal(item.g.id ?? '');
		pushGoalsDueSoonUndo({ kind: 'goal', goalId: item.g.id ?? '', label, action: 'complete' });
	}
}

function markDueSoonWontDo(item: GoalsDueSoonItem): void {
	const label = dueSoonItemLabel(item);
	const goals = (appState.goals ?? []) as GoalRecord[];
	const goalIdx = goals.findIndex((g) => g.id === item.g.id);
	if (goalIdx < 0) return;
	const normalized = normalizeGoalRecord(goals[goalIdx]);
	const updatedGoal =
		item.kind === 'subtask'
			? setSubtaskWontDo(normalized, item.s.id ?? '')
			: setGoalWontDo(normalized);
	const newGoals = [...goals];
	newGoals[goalIdx] = updatedGoal;
	appState.goals = newGoals;
	pushGoalsDueSoonUndo({
		kind: item.kind,
		goalId: item.g.id ?? '',
		subtaskId: item.kind === 'subtask' ? item.s.id ?? '' : undefined,
		label,
		action: 'wont_do'
	});
}

function undoGoalsDueSoonCheckoff(): void {
	const entry = goalsDueSoonUndo;
	if (!entry) return;
	const goals = (appState.goals ?? []) as GoalRecord[];
	const goalIdx = goals.findIndex((g) => g.id === entry.goalId);
	if (goalIdx < 0) return;
	const normalized = normalizeGoalRecord(goals[goalIdx]);
	let updatedGoal = normalized;
	if (entry.action === 'wont_do') {
		updatedGoal =
			entry.kind === 'subtask'
				? restoreSubtaskInGoal(normalized, entry.subtaskId ?? '')
				: restoreGoal(normalized);
	} else if (entry.kind === 'subtask') {
		toggleDueSoonTask(entry.goalId, entry.subtaskId ?? '');
		clearGoalsDueSoonUndo();
		return;
	} else {
		toggleDueSoonGoal(entry.goalId);
		clearGoalsDueSoonUndo();
		return;
	}
	const newGoals = [...goals];
	newGoals[goalIdx] = updatedGoal;
	appState.goals = newGoals;
	clearGoalsDueSoonUndo();
}

/** 7-day grid for current week (Mon-Sun) for 6o9x */
const weekGrid = $derived.by(() => {
	const today = new Date();
	today.setHours(0, 0, 0, 0);
	// Find Monday of current week
	const monday = new Date(today);
	const dow = today.getDay(); // 0=Sun, 1=Mon...
	monday.setDate(today.getDate() - (dow === 0 ? 6 : dow - 1));
	const days: { date: Date; dateKey: string; isToday: boolean; dayAbbr: string; dayNum: number; events: CalendarEvent[] }[] = [];
	for (let i = 0; i < 7; i++) {
		const d = new Date(monday);
		d.setDate(monday.getDate() + i);
		const dateKey = d.toISOString().slice(0, 10);
		const calDay = unifiedCalendar.find((c) => c.dateKey === dateKey);
		days.push({
			date: d,
			dateKey,
			isToday: d.getTime() === today.getTime(),
			dayAbbr: d.toLocaleDateString('en-US', { weekday: 'short' }),
			dayNum: d.getDate(),
			events: (calDay?.events ?? []).filter(e => e.type !== 'habit')
		});
	}
	return days;
});

const weekGrid2 = $derived.by(() => {
	if (weekGrid.length === 0) return [];
	const lastDay = weekGrid[weekGrid.length - 1].date;
	const days: { date: Date; dateKey: string; isToday: boolean; dayAbbr: string; dayNum: number; dayLabel: string; events: CalendarEvent[] }[] = [];
	for (let i = 1; i <= 7; i++) {
		const d = new Date(lastDay);
		d.setDate(lastDay.getDate() + i);
		const dateKey = d.toISOString().slice(0, 10);
		const calDay = unifiedCalendar.find((c) => c.dateKey === dateKey);
		const filtered = (calDay?.events ?? []).filter(e => e.type !== 'habit');
		if (!filtered.length) continue;
		days.push({
			date: d,
			dateKey,
			isToday: false,
			dayAbbr: d.toLocaleDateString('en-US', { weekday: 'short' }),
			dayNum: d.getDate(),
			dayLabel: d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }),
			events: filtered
		});
	}
	return days;
});

let showAllHabits = $state(false);
let showAllDueSoon = $state(false);
let newsOpen = $state(false);
let newsLane = $state<'us' | 'ai' | 'jp'>('us');
let newsExpanded = $state(false);

let newsState = $state<NewsState>({ us: [], ai: [], jp: [], breaking: [], fetchedAt: '', date: '' });
const hasNews = $derived((newsState.us?.length ?? 0) + (newsState.ai?.length ?? 0) + (newsState.jp?.length ?? 0) > 0);
const newsItems = $derived(newsLane === 'us' ? (newsState.us ?? []) : newsLane === 'ai' ? (newsState.ai ?? []) : (newsState.jp ?? []));

function toggleLog(habitId: string, dateKey: string): void {
	if (!appState.logs) appState.logs = {} as any;
	const logsObj = appState.logs as unknown as Record<string, Record<string, unknown>>;
	if (!logsObj[dateKey]) logsObj[dateKey] = {};
	if (logsObj[dateKey][habitId]) { delete logsObj[dateKey][habitId]; }
	else { logsObj[dateKey][habitId] = true; }
}

function logAvoid(habitId: string, dateKey: string, status: 'kept' | 'broke' | ''): void {
	if (!appState.logs) appState.logs = {} as any;
	const logsObj = appState.logs as unknown as Record<string, Record<string, unknown>>;
	if (!logsObj[dateKey]) logsObj[dateKey] = {};
	// znuc: '' clears the day; anything else toggles in/out of that status.
	if (status === '' || logsObj[dateKey][habitId] === status) {
		delete logsObj[dateKey][habitId];
	} else {
		logsObj[dateKey][habitId] = status;
	}
}

function escHtml(str: string): string {
	return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

onMount(async () => {
	const rawDismissedAlerts = localStorage.getItem(SUMMARY_ALERT_STORAGE_KEY);
	if (rawDismissedAlerts) {
		const parsed = JSON.parse(rawDismissedAlerts) as Partial<SummaryAlertState>;
		dismissedSummaryAlerts = {
			current: parsed.current === true,
			start: parsed.start === true,
			deadline: parsed.deadline === true
		};
	}

	try {
		const res = await fetch('/news');
		if (res.ok) {
			const data = await res.json();
			newsState = { us: data.us ?? [], ai: data.ai ?? [], jp: data.jp ?? [], breaking: data.breaking ?? [], fetchedAt: data.fetchedAt ?? '', date: data.date ?? '' };
		}
	} catch { /* news is optional */ }

	// WaniKani quick fetch
	try {
		const wkKey = localStorage.getItem('ritual_wanikani_key');
		if (wkKey) {
			const hd = { 'Authorization': `Bearer ${wkKey}`, 'Wanikani-Revision': '20170710' };
			const [uRes, sRes] = await Promise.all([
				fetch('https://api.wanikani.com/v2/user', { headers: hd }),
				fetch('https://api.wanikani.com/v2/summary', { headers: hd })
			]);
			if (uRes.ok && sRes.ok) {
				interface WaniKaniUser {
					data?: { level?: number };
				}
				interface WaniKaniSummary {
					data?: { 
						lessons?: Array<{ subject_ids?: unknown[] }>; 
						reviews?: Array<{ subject_ids?: unknown[] }>;
					};
				}
				const u: WaniKaniUser = await uRes.json();
				const s: WaniKaniSummary = await sRes.json();
				wkLevel = u.data?.level ?? 0;
				wkLessons = (s.data?.lessons ?? []).reduce((n: number, b) => n + (b.subject_ids?.length ?? 0), 0);
				wkReviews = (s.data?.reviews ?? []).reduce((n: number, b) => n + (b.subject_ids?.length ?? 0), 0);
				wkLoaded = true;
			}
		}
	} catch { /* wanikani is optional */ }
});

const dateLabel = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

const peopleArr = $derived(Array.isArray(appState.people) ? appState.people : Object.values(appState.people ?? {}));
const socialLogs = $derived(appState.social ?? {});
const recentSocial = $derived.by(() => {
	const last7 = new Date(); last7.setDate(last7.getDate() - 7);
	const k = last7.toISOString().slice(0, 10);
	let count = 0;
	for (const [date, sessions] of Object.entries(socialLogs)) {
		if ((date || '') >= k && Array.isArray(sessions)) {
			count += sessions.filter((s) => s?.note).length;
		}
	}
	return count;
});


// WaniKani quick stats for tile
let wkLessons = $state(0);
let wkReviews = $state(0);
let wkLevel = $state(0);
let wkLoaded = $state(false);
const wkActive = $derived(wkLoaded && (wkReviews > 0 || wkLessons > 0));

// ─── Time planner (oin9 / 2szp) ──────────────────────────────────────────────

type PlanTask = { id: string; name: string; durationMin: number; done: boolean; mode?: 'sequential' | 'parallel' };
type PlanBlock = { id: string; deadline: string; label: string; tasks: PlanTask[]; mode?: 'sequential' | 'parallel' };

// Loads today's time blocks, migrating legacy format if needed
function getBlocks(): PlanBlock[] {
	const raw = (appState as any).timePlans?.[today];
	if (!raw) return [{ id: 'b0', deadline: '', label: '', tasks: [] }];
	// Migrate legacy format { deadline, tasks } → blocks format
	if (Array.isArray(raw.blocks)) return raw.blocks;
	return [{ id: 'b0', deadline: raw.deadline || '', label: '', tasks: raw.tasks || [] }];
}

// Persists time blocks to appState and triggers Svelte reactivity
function saveBlocks(blocks: PlanBlock[]): void {
	if (!(appState as any).timePlans) (appState as any).timePlans = {};
	(appState as any).timePlans[today] = { blocks };
	(appState as any).timePlans = { ...(appState as any).timePlans };
}

// Sets a block's deadline and pushes undo if deadline is cleared
function setBlockDeadline(blockId: string, val: string): void {
	const prevBlocks = getBlocks();
	const oldVal = prevBlocks.find(b => b.id === blockId)?.deadline;
	saveBlocks(prevBlocks.map(b => b.id === blockId ? { ...b, deadline: val } : b));
	if (oldVal && !val) {
		pushUndo('Cleared deadline', () => saveBlocks(prevBlocks));
	}
}

function setBlockLabel(blockId: string, val: string): void {
	const blocks = getBlocks();
	saveBlocks(blocks.map(b => b.id === blockId ? { ...b, label: val } : b));
}

function toggleBlockMode(blockId: string): void {
	const blocks = getBlocks();
	const block = blocks.find(b => b.id === blockId);
	if (!block) return;
	const allParallel = block.tasks.every(t => (t.mode ?? 'sequential') === 'parallel');
	const newMode: 'sequential' | 'parallel' = allParallel ? 'sequential' : 'parallel';
	saveBlocks(blocks.map(b => b.id === blockId
		? { ...b, mode: newMode, tasks: b.tasks.map(t => ({ ...t, mode: newMode })) }
		: b));
}

function toggleTaskMode(blockId: string, taskId: string): void {
	saveBlocks(getBlocks().map(b => b.id === blockId
		? { ...b, tasks: b.tasks.map(t => t.id === taskId ? { ...t, mode: (t.mode ?? 'sequential') === 'sequential' ? 'parallel' : 'sequential' } : t) }
		: b));
}

function addBlock(): void {
	const blocks = getBlocks();
	saveBlocks([...blocks, { id: 'b' + Date.now().toString(36), deadline: '', label: '', tasks: [] }]);
}

function removeBlock(blockId: string): void {
	const prevBlocks = getBlocks();
	const blockLabel = prevBlocks.find(b => b.id === blockId)?.label ?? 'block';
	const blocks = prevBlocks.filter(b => b.id !== blockId);
	saveBlocks(blocks.length ? blocks : [{ id: 'b0', deadline: '', label: '', tasks: [] }]);
	pushUndo(`Removed deadline${blockLabel ? ` "${blockLabel}"` : ''}`, () => saveBlocks(prevBlocks));
}

function addTaskToBlock(blockId: string, name: string, durationMin: number): void {
	const blocks = getBlocks();
	saveBlocks(blocks.map(b => b.id === blockId
		? { ...b, tasks: [...b.tasks, { id: 'tp' + Date.now().toString(36), name, durationMin, done: false }] }
		: b));
}

function navigateEvent(evt: CalendarEvent): void {
	if (evt.type === 'habit') goto(resolve('/habits'));
	else if (evt.type === 'task') goto(resolve(evt.goalId ? `/goals?highlight=${evt.goalId}` : '/goals'));
	else if (CAREER_ENABLED && evt.type === 'career') goto(resolve('/career'));
	else if (evt.type === 'social') goto(resolve(evt.personId ? `/social?person=${evt.personId}` : '/social'));
	else goto(resolve('/'));
}

function toggleTask(taskId: string): void {
	saveBlocks(getBlocks().map(b => ({
		...b, tasks: b.tasks.map(t => t.id === taskId ? { ...t, done: !t.done } : t)
	})));
}

function removeTask(taskId: string): void {
	const prevBlocks = getBlocks();
	const taskName = prevBlocks.flatMap(b => b.tasks).find(t => t.id === taskId)?.name ?? 'task';
	saveBlocks(prevBlocks.map(b => ({ ...b, tasks: b.tasks.filter(t => t.id !== taskId) })));
	pushUndo(`Removed "${taskName}"`, () => saveBlocks(prevBlocks));
}

function moveTask(blockId: string, taskId: string, dir: 'up' | 'down'): void {
	saveBlocks(getBlocks().map(b => {
		if (b.id !== blockId) return b;
		const idx = b.tasks.findIndex(t => t.id === taskId);
		if (idx < 0) return b;
		const next = dir === 'up' ? idx - 1 : idx + 1;
		if (next < 0 || next >= b.tasks.length) return b;
		const tasks = [...b.tasks];
		[tasks[idx], tasks[next]] = [tasks[next], tasks[idx]];
		return { ...b, tasks };
	}));
}

// Planner drag handlers
function handlePlannerDragStart(blockId: string, taskId: string, e: DragEvent): void {
	e.dataTransfer!.effectAllowed = 'move';
	e.dataTransfer!.dropEffect = 'move';
	plannerDraggedTask = { blockId, taskId };
}

function handlePlannerDragOver(e: DragEvent): void {
	if (!plannerDraggedTask) return;
	e.preventDefault();
	e.dataTransfer!.dropEffect = 'move';
}

function handlePlannerDrop(blockId: string, targetTaskId: string, e: DragEvent): void {
	e.preventDefault();
	if (!plannerDraggedTask || plannerDraggedTask.blockId !== blockId || plannerDraggedTask.taskId === targetTaskId) {
		plannerDraggedTask = null;
		return;
	}
	
	const blocks = getBlocks();
	const block = blocks.find(b => b.id === blockId);
	if (!block) {
		plannerDraggedTask = null;
		return;
	}
	
	const draggedIdx = block.tasks.findIndex(t => t.id === plannerDraggedTask!.taskId);
	const targetIdx = block.tasks.findIndex(t => t.id === targetTaskId);
	
	if (draggedIdx < 0 || targetIdx < 0) {
		plannerDraggedTask = null;
		return;
	}
	
	// Reorder tasks
	const tasks = [...block.tasks];
	const [dragged] = tasks.splice(draggedIdx, 1);
	tasks.splice(targetIdx, 0, dragged);
	
	saveBlocks(blocks.map(b => b.id === blockId ? { ...b, tasks } : b));
	plannerDraggedTask = null;
}

// Planner task drag state
let plannerDraggedTask = $state<{ blockId: string; taskId: string } | null>(null);

let plannerBlockCollapsed = $state<Record<string, boolean>>({});
let blockForms = $state<Record<string, { name: string; dur: number }>>({});

// Buffer between planner tasks (uxz8 + a1jv)
const PLANNER_BUFFER_KEY = 'ritual_planner_buffer';
let plannerBuffer = $state<number>(
	typeof localStorage !== 'undefined' ? (parseInt(localStorage.getItem(PLANNER_BUFFER_KEY) ?? '0') || 0) : 0
);
function setPlannerBuffer(min: number): void {
	plannerBuffer = Math.max(0, Math.min(120, isNaN(min) ? 0 : min));
	if (typeof localStorage !== 'undefined') localStorage.setItem(PLANNER_BUFFER_KEY, String(plannerBuffer));
}
let editingTask = $state<{ id: string; name: string; dur: number } | null>(null);

// Undo stack for task/deadline deletion (d3mr)
let undoStack = $state<{ label: string; restore: () => void }[]>([]);
let undoTimer = $state<ReturnType<typeof setTimeout> | null>(null);

function pushUndo(label: string, restore: () => void): void {
	if (undoTimer) clearTimeout(undoTimer);
	undoStack = [{ label, restore }];
	undoTimer = setTimeout(() => { undoStack = []; undoTimer = null; }, 8000);
}

function doUndo(): void {
	const action = undoStack[0];
	if (!action) return;
	action.restore();
	undoStack = [];
	if (undoTimer) { clearTimeout(undoTimer); undoTimer = null; }
}

function startEditTask(t: PlanTask): void {
	editingTask = { id: t.id, name: t.name, dur: t.durationMin };
}

// Delay commit so focus can move between name input and duration select without closing
let editCommitTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleCommitEditTask(): void {
	if (editCommitTimer) clearTimeout(editCommitTimer);
	editCommitTimer = setTimeout(() => { commitEditTask(); editCommitTimer = null; }, 150);
}
function cancelCommitTimer(): void {
	if (editCommitTimer) { clearTimeout(editCommitTimer); editCommitTimer = null; }
}

function commitEditTask(): void {
	if (!editingTask) return;
	const { id, name, dur } = editingTask;
	const trimmed = name.trim();
	if (!trimmed) { editingTask = null; return; }
	saveBlocks(getBlocks().map(b => ({
		...b, tasks: b.tasks.map(t => t.id === id ? { ...t, name: trimmed, durationMin: dur } : t)
	})));
	editingTask = null;
}

function getBlockForm(id: string): { name: string; dur: number } {
	return blockForms[id] ?? { name: '', dur: 30 };
}

function submitBlockTask(blockId: string): void {
	const form = getBlockForm(blockId);
	const n = form.name.trim();
	if (!n || form.dur <= 0) return;
	addTaskToBlock(blockId, n, form.dur);
	blockForms = { ...blockForms, [blockId]: { name: '', dur: 30 } };
}

function minutesToLabel(m: number): string {
	if (m < 60) return `${m}m`;
	const h = Math.floor(m / 60), r = m % 60;
	return r ? `${h}h ${r}m` : `${h}h`;
}

function timeUntilDeadline(deadline: string): number | null {
	if (!deadline) return null;
	const [hh, mm] = deadline.split(':').map(Number);
	if (isNaN(hh ?? NaN) || isNaN(mm ?? NaN)) return null;
	const now = new Date();
	const dl = new Date(); dl.setHours(hh ?? 0, mm ?? 0, 0, 0);
	return Math.max(0, Math.round((dl.getTime() - now.getTime()) / 60000));
}

/** Format a 24h deadline string (e.g. "18:15") into 12h format (e.g. "6:15 PM") */
function formatDeadline12h(deadline: string): string {
	const [hh, mm] = deadline.split(':').map(Number);
	if (isNaN(hh) || isNaN(mm)) return deadline;
	const ampm = hh >= 12 ? 'PM' : 'AM';
	const h12 = hh > 12 ? hh - 12 : (hh === 0 ? 12 : hh);
	return `${h12}:${String(mm).padStart(2, '0')} ${ampm}`;
}

/** Compute a human-readable "Start by HH:MM AM/PM" label given a deadline and total task minutes. */
function computeStartLabel(deadline: string, totalMin: number): string | null {
	if (!deadline || totalMin <= 0) return null;
	const [hh, mm] = deadline.split(':').map(Number);
	if (isNaN(hh ?? NaN) || isNaN(mm ?? NaN)) return null;
	const startMins = (hh ?? 0) * 60 + (mm ?? 0) - totalMin;
	if (startMins < 0) return null;
	const sH = Math.floor(startMins / 60), sM = startMins % 60;
	const ampm = sH >= 12 ? 'PM' : 'AM';
	const dispH = sH > 12 ? sH - 12 : (sH === 0 ? 12 : sH);
	return `${dispH}:${String(sM).padStart(2, '0')} ${ampm}`;
}

function deadlineToMinutes(deadline: string): number | null {
	if (!deadline) return null;
	const [hh, mm] = deadline.split(':').map(Number);
	if (isNaN(hh ?? NaN) || isNaN(mm ?? NaN)) return null;
	return (hh ?? 0) * 60 + (mm ?? 0);
}

const planDerived = $derived.by(() => {
	const blocks = getBlocks();
	const buf = plannerBuffer; // reactive dependency
	const enriched = blocks.map(b => {
		// Per-task mode: group adjacent parallel tasks, sequential tasks add individually
		// Counts "slots" (sequential task or parallel group) to calculate buffer gaps
		const calcTime = (tasks: PlanTask[], onlyDone?: boolean) => {
			let total = 0;
			let slotCount = 0;
			let i = 0;
			while (i < tasks.length) {
				const t = tasks[i];
				const tMode = t.mode ?? 'sequential';
				if (tMode === 'parallel') {
					let maxDur = (onlyDone ? (t.done ? t.durationMin : 0) : t.durationMin);
					let allDone = t.done;
					while (i + 1 < tasks.length && (tasks[i + 1].mode ?? 'sequential') === 'parallel') {
						i++;
						maxDur = Math.max(maxDur, onlyDone ? (tasks[i].done ? tasks[i].durationMin : 0) : tasks[i].durationMin);
						allDone = allDone && tasks[i].done;
					}
					if (onlyDone) total += allDone ? maxDur : 0;
					else total += maxDur;
				} else {
					if (onlyDone) total += t.done ? t.durationMin : 0;
					else total += t.durationMin;
				}
				slotCount++;
				i++;
			}
			// Add buffer gaps between slots (N slots → N-1 buffers); don't count into "done" time
			if (!onlyDone && buf > 0 && slotCount > 1) total += (slotCount - 1) * buf;
			return total;
		};
		const totalMin = calcTime(b.tasks);
		const doneMin = calcTime(b.tasks, true);
		const remainingMin = totalMin - doneMin;
		const available = timeUntilDeadline(b.deadline);
		const tight = available !== null && remainingMin > available;
		const alert = available !== null && available <= 30 && b.tasks.some(t => !t.done);
		const startMinutesAway = available !== null && remainingMin > 0 ? available - remainingMin : null;
		const startAlert = startMinutesAway !== null && startMinutesAway <= 15 && startMinutesAway > -remainingMin && b.tasks.some(t => !t.done) && !alert;
		const startLabel = computeStartLabel(b.deadline, remainingMin);
		// Per-task start times
		let scheduleMin = totalMin;
		let tasksWithStart = b.tasks.map((t, ti) => {
			const [bHH, bMM] = (b.deadline || '').split(':').map(Number);
			const deadlineInMins = !isNaN(bHH) && !isNaN(bMM) ? bHH * 60 + bMM : null;
			const tMode = t.mode ?? 'sequential';
			const isParGroup = tMode === 'parallel';
			const startMin = deadlineInMins !== null ? deadlineInMins - scheduleMin : null;
			let startTime: string | null = null;
			if (startMin !== null && startMin >= 0) {
				const sH = Math.floor(startMin / 60), sM = startMin % 60;
				const ampm = sH >= 12 ? 'PM' : 'AM';
				const dispH = sH > 12 ? sH - 12 : (sH === 0 ? 12 : sH);
				startTime = `${dispH}:${String(sM).padStart(2, '0')} ${ampm}`;
			}
			// Deduct time: parallel tasks in a group share time slot
			const nextIsParallel = ti + 1 < b.tasks.length && (b.tasks[ti + 1].mode ?? 'sequential') === 'parallel';
			if (!isParGroup || !nextIsParallel) {
				// Last in parallel group or sequential: deduct the group/task time
				if (isParGroup) {
					// Find start of this parallel group
					let groupMax = t.durationMin;
					let j = ti - 1;
					while (j >= 0 && (b.tasks[j].mode ?? 'sequential') === 'parallel') {
						groupMax = Math.max(groupMax, b.tasks[j].durationMin);
						j--;
					}
					scheduleMin -= groupMax;
				} else {
					scheduleMin -= t.durationMin;
				}
				// Deduct buffer between this slot and the next (not after the last slot)
				if (buf > 0 && ti + 1 < b.tasks.length) scheduleMin -= buf;
			}
			return { ...t, startTime, startMin };
		});
		// Sort tasks by startMin (if present), fallback to original order
		tasksWithStart = tasksWithStart.slice().sort((a, b) => {
			if (a.startMin != null && b.startMin != null) return a.startMin - b.startMin;
			if (a.startMin != null) return -1;
			if (b.startMin != null) return 1;
			return 0;
		});
		// Determine effective block mode from tasks
		const allPar = b.tasks.length > 0 && b.tasks.every(t => (t.mode ?? 'sequential') === 'parallel');
		const allSeq = b.tasks.every(t => (t.mode ?? 'sequential') === 'sequential');
		const effectiveMode: string = allPar ? 'parallel' : allSeq ? 'sequential' : 'mixed';
		return { ...b, tasks: tasksWithStart, totalMin, doneMin, remainingMin, available, tight, alert, startAlert, startLabel, startMinutesAway, effectiveMode };
	});
	const anyAlert = enriched.some(b => b.alert);
	const anyStartAlert = enriched.some(b => b.startAlert);
	return { blocks: enriched, anyAlert, anyStartAlert };
});

const currentTaskAlerts = $derived.by(() => {
	const nowClock = new Date();
	const nowMinutes = nowClock.getHours() * 60 + nowClock.getMinutes();
	return planDerived.blocks.flatMap((block) => {
		const deadlineMinutes = deadlineToMinutes(block.deadline);
		if (deadlineMinutes === null || nowMinutes > deadlineMinutes) return [];
		const activeTasks = block.tasks
			.filter((task) => !task.done && task.startMin !== null && task.startMin <= nowMinutes)
			.sort((a, b) => (b.startMin ?? 0) - (a.startMin ?? 0));
		const currentTask = activeTasks[0];
		if (!currentTask) return [];
		const nextTask = block.tasks
			.filter((task) => !task.done && task.startMin !== null && task.startMin > (currentTask.startMin ?? -1))
			.sort((a, b) => (a.startMin ?? 0) - (b.startMin ?? 0))[0];
		return [{
			blockId: block.id,
			taskName: currentTask.name,
			blockLabel: block.label,
			endLabel: nextTask?.startTime ?? formatDeadline12h(block.deadline)
		}];
	});
});

function hasPlannerDeadlineTime(block: PlanBlock): boolean {
	return !!block.deadline;
}
function isPlannerBlockBlank(block: PlanBlock): boolean {
	return !block.deadline && !block.label?.trim() && block.tasks.length === 0;
}
function isPlannerBlockDraft(block: PlanBlock): boolean {
	return !block.deadline && !!(block.label?.trim() || block.tasks.length > 0);
}
const plannerConfiguredDeadlineCount = $derived(
	planDerived.blocks.filter((b) => hasPlannerDeadlineTime(b)).length
);
const plannerSetupMode = $derived(
	planDerived.blocks.length === 1 && isPlannerBlockBlank(planDerived.blocks[0])
);
const plannerDraftMode = $derived(
	planDerived.blocks.length === 1 && isPlannerBlockDraft(planDerived.blocks[0])
);
const plannerPinnedOpen = $derived(plannerSetupMode || plannerDraftMode);
const plannerSingleConfiguredMode = $derived(
	planDerived.blocks.length === 1 &&
		plannerConfiguredDeadlineCount === 1 &&
		hasPlannerDeadlineTime(planDerived.blocks[0]!)
);
const plannerCollapsible = $derived(plannerConfiguredDeadlineCount > 0);
function isPlannerBlockExpanded(block: PlanBlock): boolean {
	if (!hasPlannerDeadlineTime(block)) return true;
	return !plannerBlockCollapsed[block.id];
}
function togglePlannerBlockCollapsed(blockId: string): void {
	plannerBlockCollapsed = {
		...plannerBlockCollapsed,
		[blockId]: !plannerBlockCollapsed[blockId]
	};
}
function plannerBlockCollapsedSummary(
	block: PlanBlock & { available: number | null; tight: boolean; remainingMin: number }
): string {
	const undone = block.tasks.filter((t) => !t.done).length;
	const total = block.tasks.length;
	const parts: string[] = [];
	if (total > 0) {
		parts.push(undone === total ? `${total} task${total === 1 ? '' : 's'}` : `${undone} of ${total} left`);
	} else {
		parts.push('No tasks yet');
	}
	if (block.deadline && block.available !== null) {
		if (block.tight) {
			parts.push(`${minutesToLabel(block.remainingMin - block.available)} over`);
		} else if (block.remainingMin === 0) {
			parts.push('All done');
		} else {
			parts.push(`${minutesToLabel(block.available - block.remainingMin)} spare`);
		}
	}
	return parts.join(' · ');
}
function plannerBlockSectionLabel(block: PlanBlock): string {
	const title = block.label?.trim() || 'Deadline';
	if (block.deadline) {
		return `${title} · Before ${formatDeadline12h(block.deadline)}`;
	}
	return `${title} · Set time`;
}
function plannerBlockAriaName(block: PlanBlock): string {
	return block.label?.trim() || 'Deadline';
}
const plannerHeadTitle = $derived.by(() => {
	if (plannerSetupMode) return 'Set a deadline';
	if (plannerDraftMode) return 'Set deadline time';
	const blocks = planDerived.blocks;
	const configured = plannerConfiguredDeadlineCount;
	if (blocks.length === 1 && configured === 1 && blocks[0]?.deadline) {
		return `Before ${formatDeadline12h(blocks[0].deadline)}`;
	}
	if (configured === 0) {
		return blocks.length > 1 ? 'Draft deadlines' : 'Set deadline time';
	}
	return configured === 1 ? '1 deadline today' : `${configured} deadlines today`;
});
const plannerHeadHint = $derived.by(() => {
	if (plannerSetupMode) return 'Pick a time, optional name, and buffer — then add tasks.';
	if (plannerDraftMode) return 'Add a time to turn this draft into a deadline.';
	if (!plannerCollapsible && planDerived.blocks.length > 1) {
		return 'Set a time on each block below when you are ready.';
	}
	return '';
});

// ─── Procrastinator-friendly helpers ────────────────────────────────────────

// Motivational taglines based on completion progress
function getMotivationalTagline(pct: number): string {
	if (pct === 0) return "Every journey starts with one step";
	if (pct < 25) return "You got this! One thing at a time.";
	if (pct < 50) return "Progress! Keep the momentum going.";
	if (pct < 75) return "You're on fire! 🔥";
	if (pct < 100) return "Almost there! Finish strong!";
	return "Unstoppable! 🌟";
}

// Compute overall momentum score (habits + planner tasks)
const momentumScore = $derived.by(() => {
	const habitsDone = schedHabits.length > 0 ? done : 0;
	const habitsTotal = schedHabits.length || 1; // avoid divide by 0
	const planTasks = planDerived.blocks.flatMap((b: { tasks: PlanTask[] }) => b.tasks);
	const planDone = planTasks.filter((t: PlanTask) => t.done).length;
	const planTotal = planTasks.length || 1;
	return Math.round(((habitsDone / habitsTotal) * 0.6 + (planDone / planTotal) * 0.4) * 100);
});

// Find the most urgent/important task (for "Today's Focus")
const todaysFocusTask = $derived.by(() => {
	// Priority 1: Urgent task with deadline within 3 days
	if (urgTasks.length > 0) return { task: urgTasks[0].s, type: 'goal' as const, urgent: true };
	// Priority 2: First incomplete planner task
	const planTasks = planDerived.blocks.flatMap((b: { tasks: PlanTask[] }) => b.tasks.filter((t: PlanTask) => !t.done));
	if (planTasks.length > 0) return { task: planTasks[0], type: 'planner' as const, urgent: false };
	// Priority 3: First incomplete habit
	const incompleteHabit = sched.find(h => {
		const e = logs[today]?.[h.id];
		return h.type === 'break' ? e !== 'kept' : !e;
	});
	if (incompleteHabit) return { task: incompleteHabit, type: 'habit' as const, urgent: false };
	return null;
});

// Find the "Quick Win" — shortest incomplete task
const quickWinTask = $derived.by(() => {
	const planTasks = planDerived.blocks.flatMap((b: { tasks: PlanTask[] }) => b.tasks.filter((t: PlanTask) => !t.done)).sort((a: PlanTask, b: PlanTask) => a.durationMin - b.durationMin);
	return planTasks[0] || null;
});

// ─── New Summary Widgets (8c2d/9xje redesign) ─────────────────────────────

// "Quick Wins" — all incomplete planner tasks ≤ 15 min, sorted shortest first
const quickWins = $derived.by(() => {
	return planDerived.blocks
		.flatMap((b: { tasks: PlanTask[] }) => b.tasks.filter((t: PlanTask) => !t.done && t.durationMin <= 15))
		.sort((a: PlanTask, b: PlanTask) => a.durationMin - b.durationMin);
});

// "Today's Wins" — count of completed items today (habits only; NOT deadline-based planner tasks)
const winsToday = $derived.by(() => {
	const habitsDone = sched.filter(h => {
		const e = logs[today]?.[h.id];
		return h.type === 'break' ? e === 'kept' : !!e;
}).length;
	// Do not count time-based planner tasks (deadline blocks) in daily completion count
	return habitsDone;
});

// Total items today (for "X of Y done" display) — habits only, NOT deadline-based planner tasks
const totalToday = $derived(schedHabits.length);

// 7-day habit completion heatmap (past 7 days including today)
// oy4k: quick check-ins (e.g. drank water, vitamins) are NOT real habits and
// must not feed the 7-Day Streak — otherwise a tiny "missed water" tarnishes
// what is otherwise a perfect habit day.
const habitHeatmap = $derived.by(() => {
	const days: { dateKey: string; dayAbbr: string; done: number; total: number; pct: number }[] = [];
	for (let i = 6; i >= 0; i--) {
		const d = new Date();
		d.setDate(d.getDate() - i);
		d.setHours(0, 0, 0, 0);
		const dateKey = d.toISOString().slice(0, 10);
		const dayAbbr = i === 0 ? 'Today' : d.toLocaleDateString('en-US', { weekday: 'short' });
		const dayHabits = habits.filter(h => isScheduled(h, d) && h.quickCheckin !== true);
		const dayDone = dayHabits.filter(h => {
			const e = (logs[dateKey] as Record<string, unknown> | undefined)?.[h.id];
			return h.type === 'break' ? e === 'kept' : !!e;
		}).length;
		const total = dayHabits.length;
		days.push({ dateKey, dayAbbr, done: dayDone, total, pct: total > 0 ? Math.round((dayDone / total) * 100) : 0 });
	}
	return days;
});

// Motivational message based on progress
const motivationMsg = $derived.by(() => {
	if (totalToday === 0) return '✨ Set up your day — add tasks or habits below.';
	if (winsToday === totalToday) return '🏆 Perfect day! Everything done. You crushed it.';
	if (completionPct >= 80) return '🔥 Almost there — just a few things left!';
	if (completionPct >= 50) return '💪 Halfway through — keep the momentum going!';
	if (winsToday > 0) return `🌱 ${winsToday} win${winsToday > 1 ? 's' : ''} so far — every step counts.`;
	if (quickWins.length > 0) return `⚡ Start small — knock out "${quickWins[0].name}" in ${quickWins[0].durationMin}m.`;
	return '🎯 Your day is ahead of you. Pick one thing and start.';
});

const showCurrentAlert = $derived(currentTaskAlerts.length > 0 && !dismissedSummaryAlerts.current);
const showStartAlert = $derived(planDerived.anyStartAlert && !dismissedSummaryAlerts.start);
const showDeadlineAlert = $derived(planDerived.anyAlert && !dismissedSummaryAlerts.deadline);

function setMoodToday(val: number): void {
	const current = (appState.mood as Record<string, any>)?.[today] ?? {};
	(appState as any).mood = {
		...(appState.mood as Record<string, any>),
		[today]: { ...current, overall: val }
	};
}

// For StreakRibbon widget: top 3 habits by current streak
const topStreakHabits = $derived(
  [...habits].sort((a, b) => streak(b) - streak(a)).slice(0, 3)
);

// For ReachOut widget: up to 4 people without recent contact (7+ days)
const overdueReach = $derived.by(() => {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 7);
  const cutoffKey = cutoff.toISOString().slice(0, 10);
  return peopleArr
    .filter((p: any) => p.name)
    .filter((p: any) => {
      const lastDate = Object.entries(socialLogs as Record<string, any[]>)
        .filter(([d, sess]) => d >= cutoffKey && Array.isArray(sess) && sess.some((s: any) => s.people?.includes(p.id)))
        .map(([d]) => d)
        .sort()
        .pop();
      return !lastDate;
    })
    .slice(0, 4) as any[];
});

// For CareerHero: first 4 interested jobs to apply
const careerApplyQueue = $derived(
  (interestedJobs as any[]).filter((j: any) => j.status !== 'applied' && j.status !== 'rejected').slice(0, 4)
);
const careerNewFooterCopy = $derived(
  careerApplyQueue.length > 0 ? `+${careerApplyQueue.length} new` : '0 new'
);

// 14-day mood history for MoodStrip sparkline / bars
const moodHistory14 = $derived.by(() => {
  const pts: number[] = [];
  const d = new Date();
  for (let i = 13; i >= 0; i--) {
    const dd = new Date(d);
    dd.setDate(d.getDate() - i);
    const k = dd.toISOString().slice(0, 10);
    const entry = (moodLog as any)[k];
    pts.push(entry?.overall ?? 0);
  }
  return pts;
});

const moodBars14 = $derived.by(() => {
	const out: { key: string; level: number }[] = [];
	const d = new Date();
	for (let i = 13; i >= 0; i--) {
		const dd = new Date(d);
		dd.setDate(d.getDate() - i);
		const k = dd.toISOString().slice(0, 10);
		const entry = (moodLog as Record<string, { overall?: number } | undefined>)[k];
		out.push({ key: k, level: entry?.overall ?? 0 });
	}
	return out;
});

const hasMoodHistory = $derived(moodBars14.some((d) => d.level > 0));
const careerWidgetSparse = $derived(!careerApplyQueue.length && !applications.length);
const habitsWidgetSparse = $derived(
	!schedHabits.length && !schedCheckins.length && !topStreakHabits.length && !habitHeatmap.some((d) => d.total > 0)
);
const insightWidgetSparse = $derived(!hasMoodHistory);

/** Match urgent goal tasks to time-planner blocks for countdown badges */
function focusPlannerMinutesRemaining(ut: UrgTask): number | null {
	const nm = subtaskLabel(ut.s).trim().toLowerCase();
	if (!nm) return null;
	for (const b of planDerived.blocks) {
		if (!b.deadline) continue;
		const undone = b.tasks.filter((t: PlanTask) => !t.done);
		const hit = undone.find((t: PlanTask) => {
			const tn = (t.name || '').trim().toLowerCase();
			return tn === nm || tn.includes(nm) || nm.includes(tn);
		});
		if (hit) return timeUntilDeadline(b.deadline);
	}
	return null;
}

function formatFocusCountdownMinutes(min: number | null): string | null {
	if (min === null || min > 120) return null;
	if (min <= 0) return 'Due now';
	if (min < 60) return `${Math.max(1, Math.round(min))}m left`;
	const h = Math.floor(min / 60);
	const m = Math.round(min % 60);
	return m ? `${h}h ${m}m left` : `${h}h left`;
}
</script>

<!-- Page-level time alerts (p93d: above greeting for maximum visibility) -->
{#if showCurrentAlert}
<div class="su-page-alert su-page-alert--current" role="alert">
	<div class="su-page-alert-copy">
		{#each currentTaskAlerts as cue (cue.blockId)}
		👉 <strong>Right now: {cue.taskName}</strong>{cue.blockLabel ? ` (${cue.blockLabel})` : ''} until {cue.endLabel}{currentTaskAlerts.length > 1 ? ' · ' : ''}
		{/each}
	</div>
	<button type="button" class="su-page-alert-dismiss" aria-label="Dismiss current alert" onclick={() => dismissSummaryAlert('current')}>✕</button>
</div>
{/if}
{#if showStartAlert}
<div class="su-page-alert su-page-alert--start" role="alert">
	<div class="su-page-alert-copy">
		{#each planDerived.blocks.filter(b => b.startAlert) as ab (ab.label ?? ab.deadline)}
		{@const undoneTasks = ab.tasks.filter(t => !t.done)}
		🏃 <strong>Start by {ab.startLabel}</strong> to finish {undoneTasks.map(t => t.name).join(', ')} before {formatDeadline12h(ab.deadline)}{ab.label ? ` (${ab.label})` : ''}{planDerived.blocks.filter(b => b.startAlert).length > 1 ? ' · ' : ''}
		{/each}
	</div>
	<button type="button" class="su-page-alert-dismiss" aria-label="Dismiss start alert" onclick={() => dismissSummaryAlert('start')}>✕</button>
</div>
{/if}
{#if showDeadlineAlert}
<div class="su-page-alert su-page-alert--deadline" role="alert">
	<div class="su-page-alert-copy">
		{#each planDerived.blocks.filter(b => b.alert) as ab (ab.label ?? ab.deadline)}
		{@const alertUndoneTasks = ab.tasks.filter(t => !t.done)}
		⏰ <strong>{ab.available === 0 ? 'Deadline now!' : `${ab.available}m until ${formatDeadline12h(ab.deadline)}${ab.label ? ' (' + ab.label + ')' : ''}`}</strong> — {alertUndoneTasks.length} left: {alertUndoneTasks.map(t => t.name).join(', ')}{planDerived.blocks.filter(b => b.alert).length > 1 ? ' · ' : ''}
		{/each}
	</div>
	<button type="button" class="su-page-alert-dismiss" aria-label="Dismiss deadline alert" onclick={() => dismissSummaryAlert('deadline')}>✕</button>
</div>
{/if}

<!-- ─── Phase 3: Hero greeting ─── -->
<div class="su-hero" class:su-hero--compact={!hasCalendarEvents && careerWidgetSparse && habitsWidgetSparse}>
  <div class="su-hero-left">
    <SectionLabel>{dateLabel.toUpperCase()}</SectionLabel>
    <h1 class="su-hero-h1" style:font-family="var(--sf)">{greet()}<span class="su-hero-period">.</span></h1>
    <p class="su-hero-sub" style:font-family="var(--sf)">
      {interestedJobs.length} roles to weigh, {urgTasks.length} tasks to land, and {goals.filter(g => !g.done && g.deadline && (daysLeft(g.deadline) ?? 999) <= 7).length} goals breathing down your neck.
    </p>
  </div>
  <div class="su-hero-right">
    <Button kind="secondary" size="md" onclick={() => goto(resolve('/goals'))}>Plan tomorrow</Button>
    <Button kind="primary" size="md" onclick={() => goto(resolve('/mood'))}>Quick log →</Button>
  </div>
</div>

<!-- ─── Phase 3: 12-column dashboard grid ─── -->
<div class="su-dashboard-grid" class:su-dashboard-grid--low-data={!hasCalendarEvents && careerWidgetSparse && habitsWidgetSparse && insightWidgetSparse}>

  <!-- This week (calendar) — span 12, always first -->
  <div class="su-widget su-widget--this-week" class:su-widget--this-week--empty={!hasCalendarEvents} class:su-widget--sparse={!hasCalendarEvents}>
    <Card padding={hasCalendarEvents ? 20 : 12}>
      <CardHead eyebrow="THIS WEEK">
        {#snippet action()}
          <Button kind="ghost" size="sm" class="su-goals-link" onclick={() => goto(resolve('/goals'))}>Goals →</Button>
        {/snippet}
      </CardHead>
      {#if !hasCalendarEvents}
        <p class="su-empty su-empty--compact">Nothing scheduled this week — enjoy the open calendar.</p>
      {:else}
      <div class="su-cal-week-grid">
        {#each weekGrid as day (day.dateKey)}
        <div class="su-cal-week-col" class:su-cal-week-col--today={day.isToday} class:su-cal-week-col--has-events={day.events.length > 0}>
          <div class="su-cal-week-head">
            <span class="su-cal-week-abbr">{day.dayAbbr}</span>
            <span class="su-cal-week-num">{day.dayNum}</span>
          </div>
          <div class="su-cal-week-events">
            {#each day.events as evt, ei (`${day.dateKey}:${evt.type}:${ei}`)}
            <button type="button" class="su-cal-week-dot su-cal-week-dot--{evt.type}" class:su-cal-week-dot--done={evt.done} title={evt.label + (evt.detail ? ' · ' + evt.detail : '')} onclick={() => navigateEvent(evt)}>
              <span class="su-cal-week-dot-label">{evt.label}</span>
              {#if evt.detail}
              <span class="su-cal-week-dot-sub">{evt.detail}</span>
              {/if}
            </button>
            {/each}
          </div>
        </div>
        {/each}
      </div>
      {#if weekGrid2.length > 0}
      <div class="su-cal-upcoming-head su-cal-section-label">Next Week</div>
      <div class="su-cal-week-grid">
        {#each weekGrid2 as day (day.dateKey)}
        <div class="su-cal-week-col" class:su-cal-week-col--has-events={day.events.length > 0}>
          <div class="su-cal-week-head">
            <span class="su-cal-week-abbr">{day.dayAbbr}</span>
            <span class="su-cal-week-num">{day.dayNum}</span>
          </div>
          <div class="su-cal-week-events">
            {#each day.events as evt, ei (`${day.dateKey}:${evt.type}:${ei}`)}
            <button type="button" class="su-cal-week-dot su-cal-week-dot--{evt.type}" class:su-cal-week-dot--done={evt.done} title={evt.label + (evt.detail ? ' · ' + evt.detail : '')} onclick={() => navigateEvent(evt)}>
              <span class="su-cal-week-dot-label">{evt.label}</span>
              {#if evt.detail}
              <span class="su-cal-week-dot-sub">{evt.detail}</span>
              {/if}
            </button>
            {/each}
          </div>
        </div>
        {/each}
      </div>
      {/if}
      {/if}
    </Card>
  </div>

  <!-- Time Planner: today action row (span 8) -->
  <div class="su-widget su-widget--planner" class:su-widget--planner-collapsed={plannerSingleConfiguredMode && !isPlannerBlockExpanded(planDerived.blocks[0]!)}>
  	<Card padding={20}>
  		<CardHead eyebrow="TIME PLANNER" />
  		{#if quickWins.length > 0}
  		<div class="su-quickwins">
  			<span class="su-quickwins-label">⚡ Quick wins — knock these out first:</span>
  			<div class="su-quickwins-list">
  				{#each quickWins.slice(0, 4) as qw (qw.id)}
  					<button type="button" class="su-quickwin-chip" class:done={qw.done} onclick={() => toggleTask(qw.id)}>
  						<span class="su-quickwin-name">{qw.name}</span>
  						<span class="su-quickwin-dur">{qw.durationMin}m</span>
  					</button>
  				{/each}
  			</div>
  		</div>
  		{/if}
  		<section class="su-card su-card--planner" class:su-card--planner-collapsed={plannerSingleConfiguredMode && !isPlannerBlockExpanded(planDerived.blocks[0]!)}>
  			{#if !plannerCollapsible}
  			<div class="su-card-head su-planner-head su-planner-head--setup">
  				<h2 class="su-card-title">{plannerHeadTitle}</h2>
  				{#if plannerHeadHint}
  				<p class="su-planner-setup-hint">{plannerHeadHint}</p>
  				{/if}
  			</div>
  			{:else if plannerSingleConfiguredMode}
  			<!-- svelte-ignore a11y_click_events_have_key_events -->
  			<!-- svelte-ignore a11y_no_static_element_interactions -->
  			<div class="su-card-head su-planner-head su-planner-head--collapsible" onclick={() => togglePlannerBlockCollapsed(planDerived.blocks[0]!.id)}>
  				<h2 class="su-card-title">{plannerHeadTitle}</h2>
  				<div class="su-planner-head-actions">
  					{#if planDerived.blocks[0].deadline && planDerived.blocks.reduce((s,b)=>s+b.totalMin,0) > 0}
  						{@const totMin = planDerived.blocks.reduce((s,b)=>s+b.totalMin,0)}
  						{@const doneMin = planDerived.blocks.reduce((s,b)=>s+b.doneMin,0)}
  						{@const remMin = Math.max(0, totMin - doneMin)}
  						{@const pct = totMin > 0 ? Math.round((doneMin / totMin) * 100) : 0}
  						<span class="su-planner-stat" title="{minutesToLabel(doneMin)} done of {minutesToLabel(totMin)} planned">
  							{#if remMin === 0}
  								✓ done
  							{:else}
  								{pct}% · {minutesToLabel(remMin)} left
  							{/if}
  						</span>
  					{/if}
  					<span class="su-planner-chevron" class:open={isPlannerBlockExpanded(planDerived.blocks[0]!)} aria-hidden="true">
  <svg width="16" height="16" viewBox="0 0 18 18" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
    <polyline points="4.5,7.5 9,12 13.5,7.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>
</span>
  				</div>
  			</div>
  			{:else}
  			<div class="su-card-head su-planner-head su-planner-head--summary">
  				<h2 class="su-card-title">{plannerHeadTitle}</h2>
  				{#if plannerHeadHint}
  				<p class="su-planner-setup-hint">{plannerHeadHint}</p>
  				{/if}
  			</div>
  			{/if}
  			<div class="su-planner-body">
  			{#each planDerived.blocks as block, bi (block.id)}
  			{@const form = getBlockForm(block.id)}
  			{@const blockExpanded = isPlannerBlockExpanded(block)}
  			{@const blockCollapsible = hasPlannerDeadlineTime(block)}
  			<div
  				class="su-planner-block"
  				class:su-planner-block--multi={planDerived.blocks.length > 1}
  				class:su-planner-block--setup={plannerPinnedOpen || !hasPlannerDeadlineTime(block)}
  				class:su-planner-block--draft={!hasPlannerDeadlineTime(block)}
  				class:su-planner-block--collapsed={blockCollapsible && !blockExpanded}
  			>
  				{#if planDerived.blocks.length > 1}
  				<div class="su-planner-block-section-head">
  					<div class="su-planner-block-section-label">
  						{plannerBlockSectionLabel(block)}
  					</div>
  					{#if blockCollapsible}
  					<button
  						type="button"
  						class="su-planner-block-collapse-btn"
  						aria-expanded={blockExpanded}
  						aria-label={blockExpanded ? `Collapse ${plannerBlockAriaName(block)}` : `Expand ${plannerBlockAriaName(block)}`}
  						onclick={() => togglePlannerBlockCollapsed(block.id)}
  					>
  						<span class="su-planner-chevron" class:open={blockExpanded} aria-hidden="true">
  <svg width="16" height="16" viewBox="0 0 18 18" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
    <polyline points="4.5,7.5 9,12 13.5,7.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>
</span>
  					</button>
  					{/if}
  				</div>
  				{#if blockCollapsible && !blockExpanded}
  				<p class="su-planner-block-collapsed-summary">{plannerBlockCollapsedSummary(block)}</p>
  				{/if}
  				{/if}
  				{#if blockExpanded || !blockCollapsible}
  				{#if planDerived.blocks.length > 1}
  				<div class="su-planner-block-header">
  					<input
  						type="text"
  						class="su-planner-block-label-input"
  						placeholder="Label (e.g. Morning routine)"
  						value={block.label}
  						onchange={(e) => setBlockLabel(block.id, (e.target as HTMLInputElement).value)}
  					/>
  					{#if planDerived.blocks.length > 1}
  					<button type="button" class="su-planner-block-remove" onclick={() => removeBlock(block.id)} title="Remove this deadline block">✕</button>
  					{/if}
  				</div>
  				{/if}
  				<div class="su-planner-compact-row">
  					{#if planDerived.blocks.length === 1}
  					<div class="su-planner-compact-name">
  						<input
  							type="text"
  							class="su-planner-compact-input"
  							placeholder="Name (e.g. Dinner with a friend)"
  							value={block.label}
  							onchange={(e) => setBlockLabel(block.id, (e.target as HTMLInputElement).value)}
  						/>
  					</div>
  					{/if}
  					<div class="su-planner-compact-deadline">
  						<label for="plan-deadline-{block.id}" class="su-planner-compact-label">🕐</label>
  						<input
  							id="plan-deadline-{block.id}"
  							type="time"
  							class="su-planner-compact-input"
  							value={block.deadline}
  							onchange={(e) => setBlockDeadline(block.id, (e.target as HTMLInputElement).value)}
  						/>
  						{#if block.deadline}
  							<button type="button" class="su-planner-compact-clear" onclick={() => setBlockDeadline(block.id, '')} title="Clear deadline">✕</button>
  						{/if}
  					</div>
  					<div class="su-planner-compact-buffer">
  						<span class="su-planner-compact-label">⏱ Buffer</span>
  						<input
  							type="number"
  							class="su-planner-compact-input"
  							min="0"
  							max="120"
  							step="1"
  							placeholder="0–120 min"
  							value={plannerBuffer || ''}
  							oninput={(e) => { const v = parseInt((e.target as HTMLInputElement).value); if (!isNaN(v)) setPlannerBuffer(v); }}
  							aria-label="Buffer minutes between tasks"
  							title={plannerBuffer > 0 ? `${plannerBuffer}m break` : 'No break'}
  						/>
  					</div>
  				</div>
  				{#if block.available !== null}
  					<div class="su-planner-compact-info-row">
  						<span class="su-planner-avail" class:tight={block.tight}>
  							{block.tight ? '⚠️' : '✓'} {minutesToLabel(block.available)} available
  						</span>
  						{#if block.startLabel}
  							<span class="su-planner-startby" class:su-planner-startby--urgent={block.startMinutesAway !== null && block.startMinutesAway <= 15}>
  								▶ Start by {block.startLabel}
  							</span>
  						{/if}
  					</div>
  				{/if}
  				{#if block.tasks.length > 1}
  				<div class="su-planner-mode-row">
  					<button type="button" class="su-planner-mode-btn" onclick={() => toggleBlockMode(block.id)} title="Set all tasks to the other mode">
  						{block.effectiveMode === 'parallel' ? '⚡ All parallel' : block.effectiveMode === 'mixed' ? '🔀 Mixed' : '⏩ All sequential'}
  					</button>
  					<span class="su-planner-mode-hint">{block.effectiveMode === 'parallel' ? 'All tasks run at the same time' : block.effectiveMode === 'mixed' ? 'Per-task: tap ⚡/⏩ to toggle each' : 'Tasks run one after another'}</span>
  				</div>
  				{/if}
  				{#if block.tasks.length > 0}
  					<div class="su-planner-tasks">
  						{#each block.tasks as t, ti (t.id)}
  							{@const isNext = !t.done && block.tasks.slice(0, ti).every(prev => prev.done)}
  							<div
  								class="su-planner-task"
  								class:done={t.done}
  								class:su-planner-task--next={isNext}
  								draggable={true}
  								ondragstart={(e) => handlePlannerDragStart(block.id, t.id, e)}
  								ondragover={handlePlannerDragOver}
  								ondrop={(e) => handlePlannerDrop(block.id, t.id, e)}
  								ondragend={() => plannerDraggedTask = null}
  								role="button"
  								tabindex="0"
  								aria-label="Task: {t.name} — drag to reorder"
  							>
  <span class="su-planner-drag" aria-hidden="true" title="Drag to reorder">
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="5" cy="6" r="1.2" fill="currentColor"/>
      <circle cx="5" cy="12" r="1.2" fill="currentColor"/>
      <circle cx="9" cy="6" r="1.2" fill="currentColor"/>
      <circle cx="9" cy="12" r="1.2" fill="currentColor"/>
      <circle cx="13" cy="6" r="1.2" fill="currentColor"/>
      <circle cx="13" cy="12" r="1.2" fill="currentColor"/>
    </svg>
  </span>
  								<button type="button" class="su-planner-chk" class:on={t.done} onclick={() => toggleTask(t.id)} aria-label="Toggle {t.name}">
  									{#if t.done}✓{/if}
  								</button>
  								{#if editingTask?.id === t.id}
  									<!-- svelte-ignore a11y_autofocus -->
  									<input
  										type="text"
  										class="su-planner-task-edit-input"
  										bind:value={editingTask.name}
  										onblur={scheduleCommitEditTask}
  										onfocus={cancelCommitTimer}
  										onkeydown={(e) => { if (e.key === 'Enter') commitEditTask(); if (e.key === 'Escape') editingTask = null; }}
  										autofocus
  									/>
  									<select class="su-planner-dur-select su-planner-task-edit-dur" bind:value={editingTask.dur} onblur={scheduleCommitEditTask} onfocus={cancelCommitTimer} onchange={commitEditTask}>
  										{#each [5,10,15,20,30,45,60,90,120,150,180] as m (m)}
  											<option value={m}>{minutesToLabel(m)}</option>
  										{/each}
  									</select>
  								{:else}
  									<button type="button" class="su-planner-task-name su-planner-task-name--editable" onclick={() => startEditTask(t)} title="Click to edit">{t.name}</button>
  									<button type="button" class="su-planner-task-meta" onclick={() => startEditTask(t)} title="Click to adjust duration">
  										{#if t.startTime && !t.done}
  										<span class="su-planner-task-start">⏰ {t.startTime}</span>
  										{/if}
  										<span class="su-planner-task-dur">{minutesToLabel(t.durationMin)}</span>
  									</button>
  								{/if}
  								{#if block.tasks.length > 1}
  									<button type="button" class="su-planner-task-mode-btn" class:parallel={(t.mode ?? 'sequential') === 'parallel'} onclick={() => toggleTaskMode(block.id, t.id)} title={(t.mode ?? 'sequential') === 'parallel' ? 'Parallel — runs alongside adjacent parallel tasks' : 'Sequential — runs one at a time'}>
  										{(t.mode ?? 'sequential') === 'parallel' ? '⚡' : '⏩'}
  									</button>
  									<div class="su-planner-reorder">
  										<button type="button" class="su-planner-reorder-btn" onclick={() => moveTask(block.id, t.id, 'up')} disabled={block.tasks.indexOf(t) === 0} aria-label="Move up">▲</button>
  										<button type="button" class="su-planner-reorder-btn" onclick={() => moveTask(block.id, t.id, 'down')} disabled={block.tasks.indexOf(t) === block.tasks.length - 1} aria-label="Move down">▼</button>
  									</div>
  								{:else}
  									<span class="su-planner-task-mode-btn su-planner-task-ghost" aria-hidden="true">⏩</span>
  									<div class="su-planner-reorder su-planner-task-ghost" aria-hidden="true">
  										<span class="su-planner-reorder-btn">▲</span>
  										<span class="su-planner-reorder-btn">▼</span>
  									</div>
  								{/if}
  								<button type="button" class="su-planner-remove" onclick={() => removeTask(t.id)} aria-label="Remove {t.name}">✕</button>
  							</div>
  						{/each}
  					</div>
  					{#if block.deadline && block.available !== null}
  						<div class="su-planner-summary" class:tight={block.tight}>
  							{#if block.tight}
  								⚠️ {minutesToLabel(block.remainingMin - block.available)} over budget — consider removing tasks
  							{:else if block.remainingMin === 0}
  								✓ All tasks done!
  							{:else}
  								{minutesToLabel(block.available - block.remainingMin)} spare after remaining tasks
  							{/if}
  						</div>
  					{/if}
  				{/if}
  				<div class="su-planner-add-row">
  					<input
  						type="text"
  						class="su-planner-task-input"
  						placeholder="Task name (e.g. Wash face)"
  						value={form.name}
  						oninput={(e) => { blockForms = { ...blockForms, [block.id]: { ...getBlockForm(block.id), name: (e.target as HTMLInputElement).value } }; }}
  						onkeydown={(e) => { if (e.key === 'Enter') submitBlockTask(block.id); }}
  					/>
  					<select class="su-planner-dur-select" value={form.dur} onchange={(e) => { blockForms = { ...blockForms, [block.id]: { ...getBlockForm(block.id), dur: Number((e.target as HTMLSelectElement).value) } }; }}>
  						{#each [10,15,20,30,45,60,90,120,150,180] as m (m)}
  							<option value={m}>{minutesToLabel(m)}</option>
  						{/each}
  					</select>
  					<button type="button" class="su-planner-add-btn" onclick={() => submitBlockTask(block.id)}>+ Add</button>
  				</div>
  				{/if}
  			</div>
  			{/each}
  			<div class="su-planner-add-block-row">
  				<button type="button" class="su-planner-add-block-btn" onclick={addBlock}>+ Add another deadline</button>
  			</div>
  			</div>

  			{#if undoStack.length > 0}
  			<div class="su-planner-undo-snackbar" role="status" aria-live="polite">
  				<span class="su-planner-undo-label">{undoStack[undoStack.length - 1].label}</span>
  				<button type="button" class="su-planner-undo-btn" onclick={doUndo}>Undo</button>
  			</div>
  			{/if}
  		</section>
  	</Card>
  </div>

  <!-- Daily Focus: beside Time Planner (span 4) -->
  <div class="su-widget su-widget--focus" class:su-widget--sparse={!orderedUrgTasks.length}>
  <Card padding={!orderedUrgTasks.length ? 14 : 20}>
    <CardHead eyebrow="DAILY FOCUS" title="Top 3 today">
      {#snippet hint()}
        <span class="su-focus-hint">everything else can wait</span>
      {/snippet}
    </CardHead>
    <div class="su-focus-list">
      {#each orderedUrgTasks.slice(0, 3) as ut, i (`${ut.g.id}:${ut.s.id ?? i}:df`)}
        {@const fcMin = focusPlannerMinutesRemaining(ut)}
        {@const fcLbl = formatFocusCountdownMinutes(fcMin)}
        <div class="su-focus-row" class:su-focus-row--last={i === Math.min(2, orderedUrgTasks.length - 1)} class:su-focus-row--done={subtaskDone(ut.s)}>
          <span class="su-focus-idx">{i + 1}</span>
          <div class="su-focus-body">
            <div class="su-focus-name" style={subtaskDone(ut.s) ? 'text-decoration:line-through;opacity:0.45' : ''}>{ut.s.name ?? ut.s.text ?? ut.g.name}</div>
            <div class="su-focus-ctx" style={subtaskDone(ut.s) ? 'opacity:0.4' : ''}>{ut.g.name}</div>
          </div>
          {#if fcLbl && !subtaskDone(ut.s)}
            <span class="su-focus-countdown" title="Time until planner deadline">{fcLbl}</span>
          {/if}
          <button type="button" class="su-chk" class:on={subtaskDone(ut.s)} onclick={() => toggleDueSoonTask(ut.g.id, ut.s.id ?? '')} aria-label="Toggle task">{#if subtaskDone(ut.s)}✓{/if}</button>
        </div>
      {/each}
      {#if !orderedUrgTasks.length}
        <p class="su-empty su-empty--compact">No urgent tasks — enjoy the calm.</p>
      {/if}
    </div>
  </Card>
  </div>

  <!-- Career: primary action row (span 8) -->
  {#if CAREER_ENABLED}
  <div class="su-widget su-widget--career" class:su-widget--sparse={careerWidgetSparse}>
  <Card padding={careerWidgetSparse ? 14 : 20}>
    <div class="su-career-hero-inner">
      <div class="su-career-hero-top">
        <SectionLabel>CAREER · MISSION CONTROL</SectionLabel>
        {#if !careerWidgetSparse}
        <span class="su-career-status">Active job search</span>
        {/if}
      </div>
      {#if careerWidgetSparse}
        <p class="su-empty su-empty--compact">No roles queued yet — open Career to save targets and track applications.</p>
      {:else}
      <h2 class="su-career-hero-h2" style:font-family="var(--sf)">
        {careerApplyQueue.length || interestedJobs.length} roles worth your morning.<span class="su-career-hero-trail"> Mission-aligned, fresh.</span>
      </h2>
      <div class="su-career-hero-grid">
        <div>
          <SectionLabel>APPLY TODAY</SectionLabel>
          <div class="su-career-apply-list">
            {#each careerApplyQueue as job (job.id ?? job.title)}
              <div class="su-job-row">
                <Avatar name={job.company ?? job.title ?? 'J'} size={28} />
                <div class="su-job-info">
                  <div class="su-job-title">{job.title ?? 'Role'}</div>
                  <div class="su-job-meta">{job.company ?? ''}{job.location ? ' · ' + job.location : ''}</div>
                </div>
                <div class="su-job-fit">{job.fitScore ?? job.fit ?? '—'}%</div>
              </div>
            {/each}
            {#if !careerApplyQueue.length}
              <p class="su-empty">No roles queued — add some in Career tab.</p>
            {/if}
          </div>
        </div>
        <div>
          <SectionLabel>APPLICATIONS IN FLIGHT</SectionLabel>
          {#each [['Applied','applied'],['Phone screen','phone_screen'],['Interview','interview'],['Offer','offer'],['Rejected','rejected']] as [label, stage]}
            {@const count = applications.filter((a: any) => a.status === stage).length}
            {@const maxCount = Math.max(1, applications.length)}
            <div class="su-pipeline-row">
              <span class="su-pipeline-label">{label}</span>
              <div class="su-pipeline-bar">
                <div class="su-pipeline-fill" style="width: {Math.round((count/maxCount)*100)}%"></div>
              </div>
              <span class="su-pipeline-count" style:font-family="var(--sf)">{count}</span>
            </div>
          {/each}
        </div>
      </div>
      {/if}
      <div class="su-career-hero-footer" class:su-career-hero-footer--compact={careerWidgetSparse}>
        <div class="su-career-hero-stats">
          <span>{applications.length} applied</span>
          <span>{pipelineActive} active</span>
          <span>{careerNewFooterCopy}</span>
        </div>
        <Button kind="primary" size="sm" onclick={() => goto(resolve('/career'))}>Open Career →</Button>
      </div>
    </div>
  </Card>
  </div>
  {/if}

  <!-- Checklist: actionable row with Career (span 4) -->
  <div class="su-widget su-widget--checklist">
  <Card padding={20}>
    <CardHead eyebrow="CHECKLIST" />
    <ChecklistWidget />
  </Card>
  </div>

  <!-- Goals Due Soon: today action row (span 6) -->
  <div class="su-widget su-widget--goals-due" class:su-widget--sparse={!goalsDueSoonItems.length && !goalsDueSoonUndo}>
  <Card padding={!goalsDueSoonItems.length && !goalsDueSoonUndo ? 14 : 20}>
    <CardHead eyebrow="GOALS · DUE SOON">
      {#snippet action()}
        <Button kind="ghost" size="sm" class="su-goals-link" onclick={() => goto(resolve('/goals'))}>Goals →</Button>
      {/snippet}
    </CardHead>
    <div class="su-goals-due-grid">
      {#each goalsDueSoonItems.slice(0, 4) as item (`${item.kind}:${item.g.id}:${item.kind === 'subtask' ? item.s.id ?? subtaskLabel(item.s) : 'goal'}`)}
        {@const dl = item.dl}
        {@const chipTone = dl < 0 ? 'red' : dl <= 1 ? 'red' : dl <= 3 ? 'amber' : 'green'}
        {@const done = item.kind === 'subtask' ? subtaskDone(item.s) : !!item.g.done}
        <div class="su-goal-due-item" class:su-goal-due-item--done={done}>
          <button
            type="button"
            class="su-goal-due-body"
            onclick={(e) => { e.stopPropagation(); goto(resolve(`/goals?highlight=${encodeURIComponent(item.g.id ?? '')}`)); }}
            title="Go to goal"
          >
            <div class="su-goal-due-copy">
              <span class="su-goal-due-name" style:font-family="var(--sf)">
                {item.kind === 'subtask' ? subtaskLabel(item.s) : item.g.name}
              </span>
              {#if item.kind === 'subtask'}
                <span class="su-goal-due-ctx">{item.g.name}</span>
              {/if}
            </div>
            <Chip tone={chipTone}>{dl < 0 ? 'overdue' : dl === 0 ? 'today' : `${dl}d`}</Chip>
          </button>
          <button
            type="button"
            class="su-chk"
            class:on={done}
            onclick={(e) => {
              e.stopPropagation();
              if (!done) checkOffDueSoonItem(item);
            }}
            aria-label={item.kind === 'subtask' ? 'Mark subtask complete' : 'Mark goal complete'}
          >{#if done}✓{/if}</button>
          {#if !done}
            <button
              type="button"
              class="ibtn su-goal-due-wontdo info-tip"
              data-tip="Won't do"
              aria-label="Won't do"
              onclick={(e) => {
                e.stopPropagation();
                markDueSoonWontDo(item);
              }}
            ><span aria-hidden="true">⊘</span></button>
          {/if}
        </div>
      {/each}
      {#if goalsDueSoonUndo}
        <div class="su-goals-due-undo" role="status" aria-live="polite">
          <span class="su-goals-due-undo-label">{goalsDueSoonUndo.action === 'wont_do' ? "Marked won't do" : 'Marked complete'} — {goalsDueSoonUndo.label}</span>
          <button
            type="button"
            class="su-goals-due-undo-btn"
            onclick={(e) => {
              e.stopPropagation();
              undoGoalsDueSoonCheckoff();
            }}
          >Undo</button>
        </div>
      {/if}
      {#if !goalsDueSoonItems.length && !goalsDueSoonUndo}
        <p class="su-empty su-empty--compact">No goals due this week.</p>
      {/if}
    </div>
  </Card>
  </div>

  <!-- Mood Today: today action row (span 6) -->
  <div class="su-widget su-widget--mood" class:su-widget--sparse={!tm?.overall && !hasMoodHistory}>
  <Card padding={!tm?.overall && !hasMoodHistory ? 14 : 20}>
    <CardHead eyebrow="MOOD · TODAY">
      {#snippet action()}
        <Button kind="ghost" size="sm" class="su-goals-link" onclick={() => goto(resolve('/mood'))}>Mood →</Button>
      {/snippet}
    </CardHead>
    {#if tm?.overall && mm}
      <div class="su-mood-hero" style:color={mm.c}>{mm.lb}</div>
      <p class="su-mood-tap-hint">Log today below — last two weeks at a glance.</p>
      <EmojiMood value={tm?.overall ?? null} onchange={(val) => setMoodToday(val)} />
      <p class="su-mood-section-label">LAST 14 DAYS</p>
      <div class="su-mood-bars-wrap" aria-hidden="true">
        <svg class="su-mood-bars-svg" viewBox="0 0 280 56" width="280" height="56">
          {#each moodBars14 as day, di (day.key)}
          {@const pct = day.level ? (day.level - 1) / 4 : 0}
          {@const bh = day.level ? Math.max(6, pct * 44) : 3}
          {@const bx = 4 + di * 20}
          {@const fill = day.level ? (MOOD_MAP[day.level]?.c ?? 'var(--tx3)') : 'var(--bg2)'}
          <rect x={bx} y={52 - bh} width="12" height={bh} rx="3" fill={fill} opacity={day.level ? 0.9 : 0.35} />
          {/each}
        </svg>
        <div class="su-mood-bars-axis">
          <span>Older</span>
          <span>Today</span>
        </div>
      </div>
    {:else if !hasMoodHistory}
      <div class="su-mood-compact">
        <p class="su-mood-compact-prompt">How are you today?</p>
        <EmojiMood value={tm?.overall ?? null} onchange={(val) => setMoodToday(val)} />
      </div>
    {:else}
      <div class="su-mood-hero su-mood-hero--muted">How are you?</div>
      <p class="su-mood-tap-hint">Log today below — last two weeks at a glance.</p>
      <EmojiMood value={tm?.overall ?? null} onchange={(val) => setMoodToday(val)} />
      <p class="su-mood-section-label">LAST 14 DAYS</p>
      <div class="su-mood-bars-wrap" aria-hidden="true">
        <svg class="su-mood-bars-svg" viewBox="0 0 280 56" width="280" height="56">
          {#each moodBars14 as day, di (day.key)}
          {@const pct = day.level ? (day.level - 1) / 4 : 0}
          {@const bh = day.level ? Math.max(6, pct * 44) : 3}
          {@const bx = 4 + di * 20}
          {@const fill = day.level ? (MOOD_MAP[day.level]?.c ?? 'var(--tx3)') : 'var(--bg2)'}
          <rect x={bx} y={52 - bh} width="12" height={bh} rx="3" fill={fill} opacity={day.level ? 0.9 : 0.35} />
          {/each}
        </svg>
        <div class="su-mood-bars-axis">
          <span>Older</span>
          <span>Today</span>
        </div>
      </div>
    {/if}
  </Card>
  </div>

  <!-- Habits / Streaks — unified (span 12) -->
  <div class="su-widget su-widget--habits-streaks" class:su-widget--sparse={habitsWidgetSparse}>
  <Card padding={habitsWidgetSparse ? 14 : 20}>
    <CardHead eyebrow="HABITS" title={habitsWidgetSparse ? undefined : 'Today & streaks'}>
      {#snippet action()}
        <Button kind="ghost" size="sm" onclick={() => goto(resolve('/habits'))}>All habits →</Button>
      {/snippet}
    </CardHead>
    {#if habitsWidgetSparse}
      <p class="su-empty su-empty--compact su-empty--inline">No habits today. <Button kind="ghost" size="sm" onclick={() => goto('/habits?edit=new')}>Create one →</Button></p>
    {:else}
    <div class="su-habits-streaks-body">
      <div class="su-habits-today-panel">
        <p class="su-streaks-section-label">TODAY</p>
        {#if schedHabits.length > 0}
          <div class="su-habit-progress-bar">
            <div class="su-habit-progress-fill" style="width: {completionPct}%"></div>
          </div>
        {/if}
        {#if !schedHabits.length && !schedCheckins.length}
          <p class="su-empty su-empty--compact su-empty--inline">No habits today. <Button kind="ghost" size="sm" onclick={() => goto('/habits?edit=new')}>Create one →</Button></p>
        {:else}
          {#if schedHabits.length > 0}
            <div class="su-habit-list">
              {#each schedHabits.slice(0, 6) as h (`${h.id}:ht`)}
                {@const e = logs[today]?.[h.id]}
                {@const isDone = h.type === 'break' ? e === 'kept' : !!e}
                {@const st = streak(h)}
                <div class="su-habit-row" class:su-habit-row--done={isDone}>
                  <div class="su-habit-left">
                    <button type="button" class="su-chk" class:on={isDone} onclick={(e) => { e.stopPropagation(); toggleLog(h.id, today); }} aria-label="Toggle {h.name}">{#if isDone}✓{/if}</button>
                    <span class="su-habit-name" class:su-habit-name--done={isDone}>{h.name}</span>
                  </div>
                  <div class="su-habit-right">
                    {#if st > 0}<span class="su-habit-streak">{st}d</span>{/if}
                  </div>
                </div>
              {/each}
            </div>
          {/if}
          {#if schedCheckins.length > 0}
            <div class="su-checkins-divider">
              <span class="su-checkins-divider-label">Daily check-ins</span>
            </div>
            <div class="su-habit-list su-habit-list--checkins">
              {#each schedCheckins as h (`${h.id}:qc`)}
                {@const e = logs[today]?.[h.id]}
                {@const isDone = h.type === 'break' ? e === 'kept' : !!e}
                <div class="su-habit-row su-habit-row--checkin" class:su-habit-row--done={isDone}>
                  <div class="su-habit-left">
                    <button type="button" class="su-chk su-chk--checkin" class:on={isDone} onclick={(e) => { e.stopPropagation(); toggleLog(h.id, today); }} aria-label="Toggle {h.name}">{#if isDone}✓{/if}</button>
                    <span class="su-habit-name" class:su-habit-name--done={isDone}>{h.name}</span>
                  </div>
                </div>
              {/each}
            </div>
          {/if}
        {/if}
      </div>
      <div class="su-streaks-body" class:su-streaks-body--heatmap={habitHeatmap.some(d => d.total > 0)}>
        <div class="su-streaks-donuts-panel">
          <p class="su-streaks-section-label">TOP STREAKS</p>
          <div class="su-streak-list">
            {#each topStreakHabits as h (`${h.id}:sr`)}
              {@const st = streak(h)}
              <div class="su-streak-row">
                <Donut size={48} thickness={4} value={st} max={30}>
                  {#snippet children()}
                    <span class="su-streak-donut-num" style:font-family="var(--sf)">{st}</span>
                  {/snippet}
                </Donut>
                <div>
                  <div class="su-streak-name">{h.name}</div>
                  <div class="su-streak-meta">{st} days</div>
                </div>
              </div>
            {/each}
            {#if !topStreakHabits.length}
              <p class="su-empty">Start a habit to build streaks.</p>
            {/if}
          </div>
        </div>
        {#if habitHeatmap.some(d => d.total > 0)}
          <div class="su-streaks-heatmap">
            <p class="su-streaks-section-label">7-DAY STREAK</p>
            <div class="su-heatmap-grid">
              {#each habitHeatmap as day (day.dateKey)}
              <div class="su-heatmap-day" title="{day.dayAbbr}: {day.done}/{day.total} ({day.pct}%)">
                <div class="su-heatmap-bar-bg">
                  <div class="su-heatmap-bar-fill" style="height: {day.pct}%; background: {day.pct === 100 ? 'var(--g400)' : day.pct >= 50 ? 'var(--g300)' : day.pct > 0 ? 'color-mix(in srgb, var(--g300) 50%, var(--bd))' : 'var(--bd)'}"></div>
                </div>
                <span class="su-heatmap-label">{day.dayAbbr}</span>
                <span class="su-heatmap-val">{day.done}/{day.total}</span>
              </div>
              {/each}
            </div>
          </div>
        {/if}
      </div>
    </div>
    {/if}
  </Card>
  </div>

  <!-- People Overdue: lower row (span 6) -->
  <div class="su-widget su-widget--people" class:su-widget--sparse={!overdueReach.length}>
  <Card padding={!overdueReach.length ? 14 : 20}>
    <CardHead eyebrow="PEOPLE · OVERDUE" title="Reach out this week">
      {#snippet action()}
        <Button kind="ghost" size="sm" onclick={() => goto(resolve('/social'))}>People →</Button>
      {/snippet}
    </CardHead>
    <div class="su-reach-grid su-people-list">
      {#each overdueReach as p (`${p.id}:ro`)}
        <div class="su-reach-card su-person-row">
          <Avatar name={p.name ?? '?'} size={36} />
          <div class="su-reach-info">
            <div class="su-reach-name su-person-name">{p.name}</div>
            <div class="su-reach-meta">{p.category ?? p.rel ?? ''}</div>
          </div>
        </div>
      {/each}
      {#if !overdueReach.length}
        <p class="su-empty su-empty--compact">All caught up with people!</p>
      {/if}
    </div>
  </Card>
  </div>

  <!-- Insight: lower row (span 6) -->
  <div class="su-widget su-widget--insight" class:su-widget--sparse={insightWidgetSparse}>
  <Card padding={insightWidgetSparse ? 14 : 20}>
    <CardHead eyebrow="THIS WEEK'S INSIGHT">
      {#snippet action()}
        <Button kind="ghost" size="sm" class="su-goals-link" onclick={() => goto(resolve('/insights'))}>Insights →</Button>
      {/snippet}
    </CardHead>
    {#if insightWidgetSparse}
      <p class="su-empty su-empty--compact">Log mood for a couple of weeks to unlock weekly insights here.</p>
    {:else}
    <p class="su-insight-text" style:font-family="var(--sf)">
      Days you walked, your mood landed at <strong class="su-insight-hi">4.3/5</strong>.
    </p>
    <Sparkline values={moodHistory14} width={160} height={32} color="var(--g400)" />
    <div class="su-insight-label">14 days</div>
    {/if}
  </Card>
  </div>


</div><!-- /su-dashboard-grid -->

<!-- ─── ANCILLARY (Inbox / WaniKani / News — lower admin area) ─── -->
<section class="su-secondary-grid" class:su-secondary-grid--compact={!wkActive}>

	<!-- Inbox -->
	<div class="su-sw" class:su-sw--wide={!wkActive}>
		<Card padding={16}>
			<CardHead eyebrow="INBOX" />
			<SummaryInbox />
		</Card>
	</div>

	<!-- WaniKani (only if active) -->
	{#if wkActive}
	<div class="su-sw">
		<Card padding={20}>
			<CardHead eyebrow="WANIKANI" />
			<a
				href={wkReviews > 0 ? 'https://www.wanikani.com/review' : 'https://www.wanikani.com/lesson'}
				target="_blank"
				rel="noopener noreferrer"
				class="su-card-action"
			>
				{wkReviews > 0 ? `${wkReviews} review${wkReviews !== 1 ? 's' : ''} waiting` : `${wkLessons} new lesson${wkLessons !== 1 ? 's' : ''}`} →
			</a>
		</Card>
	</div>
	{/if}

	<!-- News digest -->
	{#if hasNews}
	<div class="su-sw su-sw--wide">
		<Card padding={16}>
			<CardHead eyebrow="NEWS DIGEST">
				{#snippet hint()}
					{#if newsState.fetchedAt}
						{new Date(newsState.fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
					{/if}
				{/snippet}
			</CardHead>
			<div class="su-news-tabs" role="tablist">
				<button type="button" role="tab" aria-selected={newsLane === 'us'} class="su-news-tab" class:on={newsLane === 'us'} onclick={() => (newsLane = 'us')}>🌍 US & World</button>
				<button type="button" role="tab" aria-selected={newsLane === 'ai'} class="su-news-tab" class:on={newsLane === 'ai'} onclick={() => (newsLane = 'ai')}>🤖 Data & AI</button>
				<button type="button" role="tab" aria-selected={newsLane === 'jp'} class="su-news-tab" class:on={newsLane === 'jp'} onclick={() => (newsLane = 'jp')}>🗾 Japan</button>
			</div>
			<div class="su-news-list">
				{#each newsItems.slice(0, newsExpanded ? 999 : 3) as item, idx (`${newsLane}:${item.link || item.title || 'n'}:${idx}`)}
					<div class="su-news-item">
						{#if item.source}<span class="su-news-source">{escHtml(item.source)}</span>{/if}
						{#if item.link}
							<a href={item.link} target="_blank" rel="noopener noreferrer" class="su-news-title">{escHtml(item.title)}</a>
						{:else}
							<span class="su-news-title su-news-title--plain">{escHtml(item.title)}</span>
						{/if}
						{#if item.summary}<p class="su-news-summary">{escHtml(item.summary)}</p>{/if}
					</div>
				{/each}
			</div>
			{#if newsItems.length > 3}
				<button type="button" class="su-show-more" onclick={() => (newsExpanded = !newsExpanded)}>
					{newsExpanded ? 'Show fewer' : `Show all ${newsItems.length}`}
				</button>
			{/if}
		</Card>
	</div>
	{/if}

</section>

<style>
/* Phase 2 kit layout */
.su-stats-row {
	display: grid;
	grid-template-columns: repeat(4, 1fr);
	gap: var(--space-3);
	margin-block-end: var(--space-4);
}

.su-core-row {
	display: grid;
	grid-template-columns: 1.4fr 1fr;
	gap: var(--space-3);
	margin-block-end: var(--space-4);
	align-items: start;
}

.su-goals-due-grid {
	display: flex;
	flex-direction: column;
	margin-block-start: var(--space-3);
}

.su-goal-due-item {
	display: flex;
	align-items: center;
	gap: var(--space-2);
	padding: var(--space-1) var(--space-1-5);
	border: 0.5px solid transparent;
	border-radius: var(--radius-sm);
	transition: background 0.12s ease, border-color 0.12s ease;
}
.su-goal-due-item:hover,
.su-goal-due-item:focus-within {
	background: color-mix(in srgb, var(--bg3) 55%, transparent);
	border-color: color-mix(in srgb, var(--bd) 80%, transparent);
}
.su-goal-due-item + .su-goal-due-item {
	margin-top: var(--space-0-5);
}
.su-goal-due-item--done .su-goal-due-name {
	text-decoration: line-through;
	opacity: 0.45;
}
.su-goal-due-item--done .su-goal-due-ctx {
	opacity: 0.4;
}

.su-goal-due-body {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--space-2);
	flex: 1;
	min-width: 0;
	padding: var(--space-1) var(--space-1-5);
	border: none;
	background: transparent;
	cursor: pointer;
	text-align: start;
}

.su-goal-due-copy {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
	flex: 1;
}

.su-goal-due-name {
	font-size: var(--text-sm-md);
	font-weight: 500;
	letter-spacing: -0.01em;
	color: var(--tx);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.su-goal-due-ctx {
	font-size: var(--text-xs);
	color: var(--tx3);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.su-goals-due-undo {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--space-2);
	margin-top: var(--space-2);
	padding: var(--space-2) var(--space-2-5);
	border-radius: var(--radius-sm);
	border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
	background: color-mix(in srgb, var(--bg3) 70%, transparent);
	font-size: var(--text-xs);
	color: var(--tx2);
}
.su-goals-due-undo-label {
	flex: 1;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.su-goals-due-undo-btn {
	flex-shrink: 0;
	background: transparent;
	border: 0.5px solid color-mix(in srgb, var(--bd2) 90%, transparent);
	color: var(--tx);
	padding: 2px var(--space-2);
	border-radius: var(--radius-sm);
	font-size: var(--text-xs);
	font-weight: 600;
	cursor: pointer;
	transition: background 0.12s ease, color 0.12s ease;
}
.su-goals-due-undo-btn:hover {
	background: color-mix(in srgb, var(--bg3) 55%, transparent);
	color: var(--g400);
}

.su-goal-due-wontdo {
	flex-shrink: 0;
	color: var(--tx2);
	font-size: var(--text-sm);
	line-height: 1;
}
.su-goal-due-wontdo:hover {
	color: var(--tx);
}

.su-person-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
  max-width: 100%;
}
.su-people-list, .su-person-row {
  min-width: 0;
  overflow: hidden;
}

.su-mood-hint {
	font-size: 0.8rem;
	color: var(--tx3);
	margin-block-start: var(--space-2);
	text-align: center;
}

.su-secondary-grid {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: var(--space-3);
	margin-top: var(--space-4);
}
.su-secondary-grid--compact {
	gap: var(--space-2);
	margin-top: var(--space-2-5);
}
.su-secondary-grid--compact :global(.card-head) {
	margin-bottom: var(--space-2);
}
.su-secondary-grid--compact :global(.su-news-item) {
	padding-block: var(--space-1-5);
}
.su-secondary-grid--compact :global(.su-news-summary) {
	margin-top: var(--space-0-5);
	line-height: 1.4;
}
.su-secondary-grid :global(.card) {
	background: color-mix(in srgb, var(--bg3) 96%, transparent);
	border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
	border-radius: var(--surface-radius, var(--radius-md));
	box-shadow: 0 1px 2px color-mix(in srgb, var(--tx) 8%, transparent);
}
.su-sw {
	min-width: 0;
}
.su-sw--wide {
	grid-column: 1 / -1;
}

@media (max-width: 640px) {
	.su-stats-row {
		grid-template-columns: repeat(2, 1fr);
	}
	.su-core-row {
		grid-template-columns: 1fr;
	}
	.su-goals-due-grid {
		grid-template-columns: 1fr;
	}
}

/* Page alerts — spacing rhythm only (classes preserved for e2e) */
:global(.su-page-alert) {
  margin-bottom: var(--space-2-5);
  gap: var(--space-2-5);
  padding-inline: var(--space-4);
}
:global(.su-page-alert-copy) {
  line-height: 1.45;
}

/* Phase 3 hero */
.su-hero {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  flex-wrap: wrap;
  margin: 0 0 var(--space-4);
  background: transparent;
  border: none;
  border-radius: 0;
}
.su-hero--compact {
  margin-bottom: var(--space-2-5);
  gap: var(--space-2);
}
.su-hero--compact .su-hero-h1 {
  font-size: clamp(24px, 3.2vw, 40px);
}
.su-hero--compact .su-hero-sub {
  margin-top: var(--space-1);
  font-size: var(--text-sm);
}
.su-hero-h1 {
  font-size: clamp(28px, 4vw, 48px);
  font-weight: 400;
  letter-spacing: -0.03em;
  line-height: 1.08;
  color: var(--tx);
  margin: var(--space-0-5) 0 0;
}
.su-hero-period { color: var(--g400); }
.su-hero-sub {
  font-style: normal;
  font-size: var(--text-sm-md);
  color: var(--tx2);
  max-width: 520px;
  line-height: 1.45;
  margin-top: var(--space-2);
}
.su-hero-right {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-shrink: 0;
}

/* Phase 3 dashboard grid */
.su-dashboard-grid {
  display: grid;
  grid-template-columns: repeat(12, 1fr);
  gap: var(--space-2-5);
  align-items: start;
}
.su-dashboard-grid--low-data {
  gap: var(--space-2);
}
.su-widget {
  grid-column: span 4;
  align-self: start;
  min-width: 0;
}
.su-widget--sparse :global(.card-head) {
  margin-bottom: var(--space-1-5);
}
.su-widget--sparse :global(.card-head__title) {
  font-size: var(--text-xl);
}
.su-widget--this-week { grid-column: span 12; }
.su-widget--this-week--empty :global(.card-head) {
  margin-bottom: var(--space-2);
}
.su-widget--planner { grid-column: span 8; }
.su-widget--focus { grid-column: span 4; }
.su-widget--career { grid-column: span 8; }
.su-widget--checklist { grid-column: span 4; }
.su-widget--goals-due,
.su-widget--mood { grid-column: span 6; }
.su-widget--habits-streaks { grid-column: span 12; }
.su-widget--people,
.su-widget--insight { grid-column: span 6; }

.su-habits-streaks-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}
.su-habits-today-panel {
  padding: var(--space-2-5) var(--space-3);
  background: color-mix(in srgb, var(--bg3) 55%, transparent);
  border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
  border-radius: var(--radius-sm);
}
.su-streaks-donuts-panel {
  min-width: 0;
}

.su-streaks-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}
.su-streaks-body--heatmap {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
  gap: var(--space-4);
  align-items: start;
}
.su-streaks-section-label {
  margin: 0 0 var(--space-2);
  font-size: var(--text-2xs);
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--tx3);
}
.su-streaks-heatmap {
  padding: var(--space-2-5) var(--space-3);
  background: color-mix(in srgb, var(--bg3) 55%, transparent);
  border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
  border-radius: var(--radius-sm);
}

/* Soft dashboard panels — match Habits Progress / Goals Analytics */
.su-dashboard-grid .su-widget :global(.card) {
  height: auto;
  background: color-mix(in srgb, var(--bg3) 96%, transparent);
  border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
  border-radius: var(--surface-radius, var(--radius-md));
  box-shadow: 0 1px 2px color-mix(in srgb, var(--tx) 8%, transparent);
}
.su-dashboard-grid .su-widget :global(.card-head) {
  margin-bottom: var(--space-2-5);
}

:global(button.su-goals-link) {
	color: var(--g400);
	font-size: var(--text-xs);
}

.su-focus-hint {
  font-size: var(--text-xs);
  color: var(--tx3);
}

.su-mood-section-label {
  margin: var(--space-3) 0 var(--space-2);
  font-size: var(--text-2xs);
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--tx3);
}

/* Time Planner — warm card composition (scoped overrides only) */
.su-widget--planner :global(.su-quickwins) {
  margin-top: var(--space-1);
  margin-bottom: var(--space-2);
}
.su-widget--planner :global(.su-quickwins-label) {
  font-size: var(--text-xs);
  color: var(--tx3);
}
.su-widget--planner :global(.su-quickwin-chip) {
  background: color-mix(in srgb, var(--bg3) 55%, transparent);
  border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
  border-radius: var(--radius-sm);
  padding: var(--space-1-5) var(--space-2-5);
  transition: border-color 0.12s ease, background 0.12s ease;
}
.su-widget--planner :global(.su-quickwin-chip:hover) {
  border-color: color-mix(in srgb, var(--g400) 35%, var(--bd));
}
.su-widget--planner-collapsed :global(.card) {
  padding-bottom: var(--space-3) !important;
}
.su-widget--planner :global(.su-card--planner) {
  margin-top: var(--space-1);
  padding: 0;
  background: transparent;
  border: none;
  box-shadow: none;
  overflow: visible;
}
.su-widget--planner :global(.su-card--planner:not(.su-card--planner-collapsed)) {
  padding: var(--space-2);
  background: color-mix(in srgb, var(--bg3) 42%, transparent);
  border: 0.5px solid color-mix(in srgb, var(--bd) 78%, transparent);
  border-radius: var(--radius-sm);
}
.su-widget--planner :global(.su-card--planner-collapsed) {
  margin-bottom: 0;
}
.su-widget--planner :global(.su-planner-head) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  margin: 0;
  padding: var(--space-2) var(--space-2-5);
  background: color-mix(in srgb, var(--bg3) 55%, transparent);
  border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
  border-radius: var(--radius-sm);
}
.su-widget--planner :global(.su-card--planner:not(.su-card--planner-collapsed) .su-planner-head) {
  background: transparent;
  border: none;
  border-radius: 0;
  padding: var(--space-1) var(--space-1) var(--space-2);
}
.su-widget--planner :global(.su-card--planner-collapsed .su-planner-head) {
  margin-bottom: 0;
}
.su-widget--planner :global(.su-planner-head--setup) {
  cursor: default;
  flex-direction: column;
  align-items: flex-start;
}
.su-widget--planner :global(.su-planner-head--collapsible) {
  cursor: pointer;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.su-widget--planner :global(.su-card--planner-collapsed .su-planner-head--collapsible) {
  background: color-mix(in srgb, var(--bg3) 55%, transparent);
  border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
  border-radius: var(--radius-sm);
}
.su-widget--planner :global(.su-planner-head--collapsible:hover) {
  border-color: color-mix(in srgb, var(--g400) 32%, var(--bd));
  background: color-mix(in srgb, var(--g400) 6%, var(--bg3));
}
.su-widget--planner :global(.su-planner-head--summary) {
  cursor: default;
  flex-direction: column;
  align-items: flex-start;
}
.su-widget--planner :global(.su-planner-head--summary .su-planner-setup-hint) {
  margin-top: var(--space-1);
}
.su-widget--planner :global(.su-planner-head-actions) {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-shrink: 0;
}
.su-widget--planner :global(.su-planner-stat) {
  display: inline-flex;
  align-items: center;
  padding: var(--space-0-5) var(--space-2);
  border-radius: var(--radius-pill);
  background: color-mix(in srgb, var(--g400) 10%, transparent);
  color: var(--tx2);
  font-size: var(--text-xs);
  font-weight: 500;
  white-space: nowrap;
}
.su-widget--planner :global(.su-planner-chevron) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: var(--radius-sm);
  border: 0.5px solid color-mix(in srgb, var(--bd) 78%, transparent);
  background: color-mix(in srgb, var(--bg) 92%, transparent);
  color: var(--tx2);
  transition: transform 0.2s ease, border-color 0.12s ease, background 0.12s ease;
}
.su-widget--planner :global(.su-planner-chevron svg) {
  display: block;
  transition: transform 0.2s ease;
}
.su-widget--planner :global(.su-planner-chevron.open svg) {
  transform: rotate(180deg);
}
.su-widget--planner :global(.su-planner-setup-hint) {
  margin: var(--space-1) 0 0;
  font-size: var(--text-xs);
  line-height: 1.4;
  color: var(--tx3);
  font-weight: 400;
}
.su-widget--planner :global(.su-card-title) {
  font-size: var(--text-md);
  font-weight: 600;
  letter-spacing: -0.01em;
  min-width: 0;
}
.su-widget--planner :global(.su-planner-body) {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding-top: var(--space-1);
}
.su-widget--planner :global(.su-planner-block) {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  background: color-mix(in srgb, var(--bg) 88%, transparent);
  border: 0.5px solid color-mix(in srgb, var(--bd) 78%, transparent);
  border-radius: var(--radius-sm);
  box-shadow: 0 1px 2px color-mix(in srgb, var(--tx) 4%, transparent);
}
.su-widget--planner :global(.su-planner-block--setup) {
  background: color-mix(in srgb, var(--g400) 5%, var(--bg));
  border-color: color-mix(in srgb, var(--g400) 22%, var(--bd));
}
.su-widget--planner :global(.su-planner-block--draft) {
  border-color: color-mix(in srgb, var(--a400) 24%, var(--bd));
  background: color-mix(in srgb, var(--a400) 5%, var(--bg));
}
.su-widget--planner :global(.su-planner-block--collapsed) {
  gap: var(--space-1);
  padding-bottom: var(--space-2);
}
.su-widget--planner :global(.su-planner-block-section-head) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  margin: calc(-1 * var(--space-3)) calc(-1 * var(--space-3)) 0;
  padding: var(--space-1-5) var(--space-2) var(--space-1-5) var(--space-3);
  background: color-mix(in srgb, var(--bg3) 55%, transparent);
  border-bottom: 0.5px solid color-mix(in srgb, var(--bd) 70%, transparent);
  border-radius: var(--radius-sm) var(--radius-sm) 0 0;
}
.su-widget--planner :global(.su-planner-block--draft .su-planner-block-section-head) {
  background: color-mix(in srgb, var(--a400) 8%, var(--bg3));
}
.su-widget--planner :global(.su-planner-block-section-head .su-planner-block-section-label) {
  margin: 0;
  padding: 0;
  background: transparent;
  border: none;
  border-radius: 0;
  flex: 1;
  min-width: 0;
}
.su-widget--planner :global(.su-planner-block-collapse-btn) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
  color: inherit;
}
.su-widget--planner :global(.su-planner-block-collapse-btn:hover .su-planner-chevron) {
  border-color: color-mix(in srgb, var(--g400) 32%, var(--bd));
  background: color-mix(in srgb, var(--g400) 6%, var(--bg3));
}
.su-widget--planner :global(.su-planner-block-collapsed-summary) {
  margin: 0;
  font-size: var(--text-xs);
  line-height: 1.4;
  color: var(--tx2);
}
.su-widget--planner :global(.su-planner-block-section-label) {
  margin: calc(-1 * var(--space-3)) calc(-1 * var(--space-3)) 0;
  padding: var(--space-1-5) var(--space-3);
  font-size: var(--text-2xs);
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--tx2);
  background: color-mix(in srgb, var(--bg3) 55%, transparent);
  border-bottom: 0.5px solid color-mix(in srgb, var(--bd) 70%, transparent);
  border-radius: var(--radius-sm) var(--radius-sm) 0 0;
}
.su-widget--planner :global(.su-planner-block--draft .su-planner-block-section-label) {
  background: color-mix(in srgb, var(--a400) 8%, var(--bg3));
  color: var(--tx);
}
.su-widget--planner :global(.su-planner-block-header) {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: 0;
  margin: 0;
}
.su-widget--planner :global(.su-planner-block--multi .su-planner-block-header) {
  padding-top: var(--space-1);
}
.su-widget--planner :global(.su-planner-block-label-input) {
  flex: 1;
  min-width: 0;
}
.su-widget--planner :global(.su-planner-block-remove) {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  border-radius: var(--radius-sm);
  border: 0.5px solid color-mix(in srgb, var(--bd) 75%, transparent);
  background: color-mix(in srgb, var(--bg3) 45%, transparent);
  color: var(--tx3);
  font-size: var(--text-sm);
  padding: 0;
}
.su-widget--planner :global(.su-planner-block-remove:hover) {
  border-color: color-mix(in srgb, var(--r400) 35%, var(--bd));
  color: var(--r400);
  background: color-mix(in srgb, var(--r400) 8%, var(--bg3));
}
.su-widget--planner :global(.su-planner-compact-row) {
  display: grid;
  grid-template-columns: minmax(8.5rem, auto) minmax(6.5rem, auto);
  align-items: center;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
}
.su-widget--planner :global(.su-planner-block:not(.su-planner-block--multi) .su-planner-compact-row) {
  grid-template-columns: minmax(0, 1.35fr) minmax(8.5rem, auto) minmax(6.5rem, auto);
}
.su-widget--planner :global(.su-planner-compact-name) {
  min-width: 0;
}
.su-widget--planner :global(.su-planner-compact-deadline) {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  min-width: 0;
}
.su-widget--planner :global(.su-planner-compact-buffer) {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  min-width: 0;
}
.su-widget--planner :global(.su-planner-compact-label) {
  font-size: var(--text-xs);
  color: var(--tx3);
  white-space: nowrap;
  flex-shrink: 0;
}
.su-widget--planner :global(.su-planner-compact-deadline .su-planner-compact-input[type='time']) {
  flex: 0 1 auto;
  min-width: 8.5rem;
  width: 8.5rem;
  max-width: 100%;
  min-height: 32px;
  padding: var(--space-1-5) var(--space-2);
  padding-right: var(--space-2);
  font-size: var(--text-sm);
  line-height: 1.4;
  font-family: inherit;
  font-variant-numeric: tabular-nums;
  appearance: none;
  -webkit-appearance: none;
  box-sizing: border-box;
}
.su-widget--planner :global(.su-planner-compact-deadline .su-planner-compact-input[type='time']::-webkit-calendar-picker-indicator) {
  width: 14px;
  height: 14px;
  margin-inline-start: 2px;
  opacity: 0.42;
  cursor: pointer;
}
.su-widget--planner :global(.su-planner-compact-buffer .su-planner-compact-input[type='number']) {
  flex: 0 0 auto;
  min-width: 6.5rem;
  width: 6.5rem;
  max-width: 100%;
  font-variant-numeric: tabular-nums;
}
.su-widget--planner :global(.su-planner-compact-clear) {
  width: 24px;
  height: 24px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--tx3);
  padding: 0;
  flex-shrink: 0;
}
.su-widget--planner :global(.su-planner-compact-clear:hover) {
  background: color-mix(in srgb, var(--bd) 30%, transparent);
  color: var(--tx2);
}
.su-widget--planner :global(.su-planner-compact-info-row) {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
  margin: 0;
  padding: 0;
}
.su-widget--planner :global(.su-planner-avail),
.su-widget--planner :global(.su-planner-startby) {
  display: inline-flex;
  align-items: center;
  padding: var(--space-1) var(--space-2);
  border-radius: var(--radius-pill);
  font-size: var(--text-xs);
  font-weight: 500;
  line-height: 1.4;
  font-family: inherit;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.su-widget--planner :global(.su-planner-avail) {
  background: color-mix(in srgb, var(--g400) 10%, transparent);
  color: var(--tx2);
}
.su-widget--planner :global(.su-planner-avail.tight) {
  background: color-mix(in srgb, var(--r400) 10%, transparent);
  color: var(--r400);
}
.su-widget--planner :global(.su-planner-startby) {
  background: color-mix(in srgb, var(--bg3) 55%, transparent);
  color: var(--tx3);
}
.su-widget--planner :global(.su-planner-startby--urgent) {
  background: color-mix(in srgb, var(--a400) 12%, transparent);
  color: var(--tx);
}
.su-widget--planner :global(.su-planner-mode-row) {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: var(--space-2) var(--space-2-5);
  padding: var(--space-1-5) var(--space-2);
  margin: 0;
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--bg3) 40%, transparent);
  border: 0.5px solid color-mix(in srgb, var(--bd) 60%, transparent);
}
.su-widget--planner :global(.su-planner-mode-btn) {
  background: color-mix(in srgb, var(--g400) 10%, var(--bg3));
  border: 0.5px solid color-mix(in srgb, var(--g400) 28%, var(--bd));
  border-radius: var(--radius-pill);
  color: var(--tx);
  font-size: var(--text-xs);
  font-weight: 600;
  padding: var(--space-1) var(--space-2-5);
  white-space: nowrap;
}
.su-widget--planner :global(.su-planner-mode-btn:hover) {
  border-color: color-mix(in srgb, var(--g400) 45%, var(--bd));
  background: color-mix(in srgb, var(--g400) 16%, var(--bg3));
  color: var(--tx);
}
.su-widget--planner :global(.su-planner-mode-hint) {
  font-size: var(--text-xs);
  color: var(--tx3);
  line-height: 1.35;
  min-width: 0;
}
.su-widget--planner :global(.su-planner-compact-input),
.su-widget--planner :global(.su-planner-task-input),
.su-widget--planner :global(.su-planner-task-edit-input),
.su-widget--planner :global(.su-planner-block-label-input),
.su-widget--planner :global(.su-planner-dur-select) {
  background: color-mix(in srgb, var(--bg) 94%, transparent);
  border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
  border-radius: var(--radius-sm);
  color: var(--tx);
  font-family: inherit;
  font-size: var(--text-sm);
  line-height: 1.4;
  min-height: 32px;
  padding: var(--space-1-5) var(--space-2);
  box-sizing: border-box;
}
.su-widget--planner :global(.su-planner-dur-select) {
  appearance: none;
  -webkit-appearance: none;
  -moz-appearance: none;
  padding-right: calc(var(--space-4) + 2px);
  background-color: color-mix(in srgb, var(--bg) 94%, transparent);
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%23888' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 8px center;
  background-size: 10px 6px;
}
.su-widget--planner :global(.su-planner-compact-input:focus),
.su-widget--planner :global(.su-planner-task-input:focus),
.su-widget--planner :global(.su-planner-task-edit-input:focus),
.su-widget--planner :global(.su-planner-block-label-input:focus),
.su-widget--planner :global(.su-planner-dur-select:focus) {
  border-color: color-mix(in srgb, var(--g400) 45%, var(--bd));
  outline: none;
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--g400) 12%, transparent);
}
.su-widget--planner :global(.su-planner-tasks) {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: 0;
  margin: 0;
}
.su-widget--planner :global(.su-planner-task) {
  display: flex;
  align-items: center;
  gap: var(--space-1-5);
  padding: var(--space-1-5) var(--space-2);
  min-height: 36px;
  background: color-mix(in srgb, var(--bg3) 45%, transparent);
  border: 0.5px solid color-mix(in srgb, var(--bd) 72%, transparent);
  border-radius: var(--radius-sm);
  margin-bottom: 0;
}
.su-widget--planner :global(.su-planner-task:hover) {
  background: color-mix(in srgb, var(--bg3) 55%, var(--bg));
  border-color: color-mix(in srgb, var(--g400) 22%, var(--bd));
}
.su-widget--planner :global(.su-planner-task--next) {
  border-color: color-mix(in srgb, var(--g400) 38%, var(--bd));
  background: color-mix(in srgb, var(--g400) 8%, var(--bg));
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--g400) 10%, transparent);
}
.su-widget--planner :global(.su-planner-task-name) {
  flex: 1;
  min-width: 0;
  text-align: left;
}
.su-widget--planner :global(.su-planner-task-meta) {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  padding: var(--space-0-5) var(--space-1-5);
  border-radius: var(--radius-pill);
  border: 0.5px solid color-mix(in srgb, var(--bd) 70%, transparent);
  background: color-mix(in srgb, var(--bg3) 40%, transparent);
  font-size: var(--text-xs);
  line-height: 1.4;
  font-family: inherit;
  color: var(--tx2);
  min-width: min-content;
  flex-shrink: 0;
}
.su-widget--planner :global(.su-planner-task-start) {
  font-size: var(--text-xs);
  line-height: 1.4;
  font-family: inherit;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex-shrink: 0;
}
.su-widget--planner :global(.su-planner-task-meta:hover) {
  border-color: color-mix(in srgb, var(--g400) 30%, var(--bd));
  background: color-mix(in srgb, var(--g400) 8%, var(--bg3));
  color: var(--tx);
}
.su-widget--planner :global(.su-planner-task-mode-btn) {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  border-radius: var(--radius-pill);
  border: 0.5px solid color-mix(in srgb, var(--bd) 78%, transparent);
  background: color-mix(in srgb, var(--bg3) 50%, transparent);
  color: var(--tx2);
  font-size: var(--text-sm);
  padding: 0;
}
.su-widget--planner :global(.su-planner-task-mode-btn.parallel) {
  background: color-mix(in srgb, var(--a400) 14%, transparent);
  border-color: color-mix(in srgb, var(--a400) 32%, var(--bd));
  color: var(--tx);
}
.su-widget--planner :global(.su-planner-task-mode-btn:hover) {
  border-color: color-mix(in srgb, var(--g400) 35%, var(--bd));
  background: color-mix(in srgb, var(--g400) 10%, var(--bg3));
  color: var(--tx);
}
.su-widget--planner :global(.su-planner-reorder) {
  display: inline-flex;
  flex-direction: column;
  gap: 0;
  border: 0.5px solid color-mix(in srgb, var(--bd) 72%, transparent);
  border-radius: var(--radius-sm);
  overflow: hidden;
  flex-shrink: 0;
}
.su-widget--planner :global(.su-planner-reorder-btn) {
  width: 22px;
  height: 17px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  margin: 0;
  border: none;
  border-radius: 0;
  font-size: 8px;
  line-height: 1;
  color: var(--tx3);
  background: color-mix(in srgb, var(--bg3) 45%, transparent);
}
.su-widget--planner :global(.su-planner-reorder-btn + .su-planner-reorder-btn) {
  border-top: 0.5px solid color-mix(in srgb, var(--bd) 65%, transparent);
}
.su-widget--planner :global(.su-planner-reorder-btn:hover:not(:disabled)) {
  background: color-mix(in srgb, var(--g400) 12%, var(--bg3));
  color: var(--tx);
}
.su-widget--planner :global(.su-planner-reorder-btn:disabled) {
  opacity: 0.3;
}
.su-widget--planner :global(.su-planner-remove) {
  width: 26px;
  height: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  border-radius: var(--radius-sm);
  border: none;
  background: transparent;
  color: var(--tx3);
  font-size: var(--text-sm);
  opacity: 0.75;
  padding: 0;
}
.su-widget--planner :global(.su-planner-remove:hover) {
  background: color-mix(in srgb, var(--bd) 35%, transparent);
  color: var(--tx2);
  opacity: 1;
}
.su-widget--planner :global(.su-planner-summary) {
  display: inline-flex;
  align-items: center;
  width: fit-content;
  max-width: 100%;
  margin: 0;
  padding: var(--space-1) var(--space-2-5);
  border: none;
  border-radius: var(--radius-pill);
  background: color-mix(in srgb, var(--g400) 12%, transparent);
  font-size: var(--text-xs);
  font-weight: 500;
  color: var(--tx2);
  line-height: 1.35;
}
.su-widget--planner :global(.su-planner-summary.tight) {
  background: color-mix(in srgb, var(--r400) 12%, transparent);
  color: var(--r400);
  border: none;
}
.su-widget--planner :global(.su-planner-add-row) {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: var(--space-2);
  margin: 0;
  padding: var(--space-2) 0 0;
  border-top: 0.5px solid color-mix(in srgb, var(--bd) 55%, transparent);
}
.su-widget--planner :global(.su-planner-add-btn),
.su-widget--planner :global(.su-planner-add-block-btn) {
  background: color-mix(in srgb, var(--bg3) 55%, transparent);
  border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
  border-radius: var(--radius-sm);
  color: var(--tx2);
  font-size: var(--text-xs);
  padding: var(--space-1-5) var(--space-2-5);
  white-space: nowrap;
}
.su-widget--planner :global(.su-planner-add-btn:hover),
.su-widget--planner :global(.su-planner-add-block-btn:hover) {
  border-color: color-mix(in srgb, var(--g400) 35%, var(--bd));
  color: var(--tx);
}
.su-widget--planner :global(.su-planner-add-block-row) {
  margin: 0;
  padding: var(--space-1) 0 0;
  border-top: 0.5px solid color-mix(in srgb, var(--bd) 55%, transparent);
}
.su-widget--planner :global(.su-planner-undo-snackbar) {
  margin-top: var(--space-2);
  border-radius: var(--radius-sm);
  border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
  background: color-mix(in srgb, var(--bg3) 70%, transparent);
}

/* Career hero widget */
.su-career-hero-inner {
  padding: 0;
  position: relative;
}
.su-career-hero-top {
  display: flex; align-items: center; gap: var(--space-2); margin-bottom: var(--space-2);
}
.su-career-status {
  font-size: var(--text-xs); color: var(--g400); font-weight: 600;
  padding: 2px var(--space-2); border-radius: var(--radius-pill);
  background: color-mix(in srgb, var(--g400) 12%, transparent);
}
.su-career-hero-h2 {
  font-size: var(--text-xl); font-weight: 400; letter-spacing: -0.025em;
  line-height: 1.2; margin: var(--space-1-5) 0 var(--space-3); max-width: 540px;
}
.su-career-hero-trail {
  display: block;
  color: var(--tx3);
  font-style: normal;
  font-size: var(--text-sm);
  margin-top: var(--space-1);
  font-weight: 400;
  letter-spacing: 0;
}
.su-career-hero-grid { display: grid; grid-template-columns: 1.2fr 1fr; gap: var(--space-4); }
.su-career-apply-list { display: flex; flex-direction: column; gap: var(--space-2); margin-top: var(--space-2); }
.su-job-row {
  display: grid; grid-template-columns: auto 1fr auto; gap: var(--space-3); align-items: center;
  padding: var(--space-2-5) var(--space-3);
  background: color-mix(in srgb, var(--bg3) 55%, transparent);
  border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
  border-radius: var(--radius-sm);
}
.su-job-title { font-size: var(--text-sm-md); font-weight: 600; color: var(--tx); }
.su-job-meta { font-size: var(--text-2xs); color: var(--tx3); }
.su-job-fit { font-size: var(--text-xs); font-weight: 700; color: var(--g600); text-transform: uppercase; }
.su-pipeline-row {
  display: grid; grid-template-columns: 80px 1fr 28px; gap: var(--space-2); align-items: center;
  margin-bottom: var(--space-2);
}
.su-pipeline-label { font-size: var(--text-2xs); color: var(--tx3); }
.su-pipeline-bar {
  height: 18px; background: var(--bg2); border-radius: var(--radius-xs); overflow: hidden;
}
.su-pipeline-fill { height: 100%; background: var(--g400); border-radius: var(--radius-xs); }
.su-pipeline-count { font-size: var(--text-md); font-weight: 500; color: var(--tx); text-align: right; }
.su-career-hero-footer {
  display: flex; justify-content: space-between; align-items: center;
  border-top: 0.5px solid var(--bd); padding-top: var(--space-3); margin-top: var(--space-4);
}
.su-career-hero-footer--compact {
  margin-top: var(--space-2);
  padding-top: 0;
  border-top: none;
}
.su-career-hero-stats { display: flex; gap: var(--space-4); font-size: var(--text-xs); color: var(--tx2); }

/* Habits Today rows — align with Goals list rhythm */
.su-widget--habits :global(.su-habit-list) {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  margin-top: var(--space-2);
}
.su-widget--habits :global(.su-habit-row) {
  border-bottom: none;
  padding: var(--space-2) var(--space-2-5);
  border-radius: var(--radius-sm);
  border: 0.5px solid transparent;
  transition: background 0.12s ease, border-color 0.12s ease;
}
.su-widget--habits :global(.su-habit-row:hover) {
  background: color-mix(in srgb, var(--bg3) 55%, transparent);
  border-color: color-mix(in srgb, var(--bd) 80%, transparent);
}

/* StreakRibbon */
.su-streak-list { display: flex; flex-direction: column; gap: var(--space-2); margin-top: var(--space-3); }
.su-streak-row {
  display: flex; gap: var(--space-3); align-items: center;
  padding: var(--space-2) var(--space-2-5);
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--bg3) 55%, transparent);
  border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
}
.su-streak-name { font-size: var(--text-sm-md); font-weight: 600; color: var(--tx); }
.su-streak-meta { font-size: var(--text-2xs); color: var(--tx3); }
.su-streak-donut-num { font-size: var(--text-2xs); font-weight: 600; color: var(--tx); }

/* DailyFocus */
.su-focus-list { display: flex; flex-direction: column; gap: var(--space-1); margin-top: var(--space-3); }
.su-focus-row {
  display: grid; grid-template-columns: auto 1fr auto auto; gap: var(--space-2-5); align-items: center;
  padding: var(--space-2) var(--space-2-5);
  border: 0.5px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  transition: background 0.12s ease, border-color 0.12s ease;
}
.su-focus-row:hover {
  background: color-mix(in srgb, var(--bg3) 55%, transparent);
  border-color: color-mix(in srgb, var(--bd) 80%, transparent);
}
.su-focus-row--last { border-bottom: none; }
.su-focus-idx { font-size: var(--text-base); font-weight: 600; color: var(--tx3); min-width: 20px; }
.su-focus-name { font-size: var(--text-sm-md); color: var(--tx); }
.su-focus-ctx { font-size: var(--text-2xs); color: var(--tx3); margin-top: 2px; }
.su-focus-body { min-width: 0; }
.su-focus-countdown {
  font-size: var(--text-xs);
  font-weight: 700;
  letter-spacing: 0.04em;
  color: var(--tx);
  background: color-mix(in srgb, var(--a400) 22%, var(--bg-soft));
  border: 0.5px solid color-mix(in srgb, var(--a400) 45%, var(--bd));
  padding: var(--space-1) var(--space-2-5);
  border-radius: var(--radius-full);
  white-space: nowrap;
}

/* ReachOut */
.su-reach-grid {
  display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); margin-top: var(--space-3);
  overflow: hidden;
}
.su-reach-card {
  display: flex; gap: var(--space-3); align-items: center;
  padding: var(--space-2-5) var(--space-3);
  background: color-mix(in srgb, var(--bg3) 55%, transparent);
  border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
  border-radius: var(--radius-sm); min-width: 0; overflow: hidden;
}
.su-reach-info { min-width: 0; flex: 1; overflow: hidden; }
.su-reach-name { font-size: var(--text-sm-md); font-weight: 600; color: var(--tx); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.su-reach-meta { font-size: var(--text-2xs); color: var(--tx3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }

/* MoodStrip */
.su-mood-hero {
  font-family:var(--sf);
  font-size: clamp(26px, 3vw, 36px);
  font-weight: 600;
  line-height: 1.15;
  margin: 0 0 var(--space-2) 0;
  color: var(--tx);
}
.su-mood-hero--muted { color: var(--tx2); }
.su-mood-compact {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.su-mood-compact-prompt {
  margin: 0;
  font-size: var(--text-sm-md);
  color: var(--tx2);
  line-height: 1.35;
}
.su-mood-tap-hint {
  font-size: var(--text-xs);
  color: var(--tx3);
  margin: 0 0 var(--space-3) 0;
}
.su-mood-bars-wrap { margin-top: var(--space-3); }
.su-mood-bars-svg { display: block; width: 100%; max-width: 320px; height: auto; }
.su-mood-bars-axis {
  display: flex;
  justify-content: space-between;
  font-size: var(--text-2xs);
  color: var(--tx3);
  margin-top: var(--space-1);
  max-width: 320px;
}
.su-mood-spark { margin-top: var(--space-3); }
.su-mood-spark-labels {
  display: flex; justify-content: space-between;
  font-size: var(--text-xs); color: var(--tx3); margin-top: var(--space-1);
}

/* InsightSnippet */
.su-insight-text {
  font-size: var(--text-lg); font-weight: 400; letter-spacing: -0.015em; line-height: 1.35;
  margin: var(--space-1-5) 0 var(--space-2); color: var(--tx);
}
.su-insight-hi { color: var(--g400); }
.su-insight-label { font-size: var(--text-xs); color: var(--tx3); margin-top: var(--space-1); }

/* Empty states — aligned with Goals Analytics / Habits Progress surfaces */
.su-empty {
  color: var(--tx3);
  font-size: var(--text-sm);
  font-style: normal;
  line-height: 1.45;
  margin: var(--space-1-5) 0 0;
  padding: var(--space-2-5) var(--space-3);
  background: color-mix(in srgb, var(--bg3) 55%, transparent);
  border: 0.5px solid color-mix(in srgb, var(--bd) 80%, transparent);
  border-radius: var(--radius-sm);
}
.su-empty--compact {
  margin-top: 0;
  padding: var(--space-1-5) var(--space-2-5);
  line-height: 1.4;
  font-size: var(--text-sm);
}
.su-empty--inline {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1) var(--space-2);
}

/* Responsive: tighten on laptop, collapse on mobile */
@media (max-width: 1280px) {
  .su-widget--planner { grid-column: span 12; }
  .su-widget--focus { grid-column: span 12; }
  .su-widget--career { grid-column: span 12; }
  .su-widget--checklist { grid-column: span 12; }
  .su-widget--goals-due { grid-column: span 6; }
  .su-widget--mood { grid-column: span 6; }
  .su-widget--habits-streaks { grid-column: span 12; }
  .su-streaks-body--heatmap {
    grid-template-columns: 1fr;
  }
  .su-widget--people { grid-column: span 6; }
  .su-widget--insight { grid-column: span 6; }
  .su-career-hero-grid { grid-template-columns: 1fr; gap: var(--space-3); }
}

@media (max-width: 900px) {
  .su-dashboard-grid {
    grid-template-columns: 1fr;
  }
  .su-widget,
  .su-widget--planner,
  .su-widget--habits-streaks,
  .su-widget--career,
  .su-widget--checklist,
  .su-widget--mood,
  .su-widget--focus,
  .su-widget--goals-due,
  .su-widget--people,
  .su-widget--insight {
    grid-column: span 1;
  }
  .su-reach-grid { grid-template-columns: 1fr; }
}
</style>
