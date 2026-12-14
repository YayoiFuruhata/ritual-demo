<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/stores';
	import { tick, untrack } from 'svelte';
	import {
		addSubtaskToGoal,
		calculateGoalProgress,
		deadlineState,
		deleteSubtaskFromGoal,
		getSubtaskById,
		latestSubtaskCompletedMs,
		normalizeGoalRecord,
		restoreGoal,
		restoreSubtaskInGoal,
		saveGoalRecord,
		setGoalWontDo,
		setSubtaskWontDo,
		subtaskIsActive,
		subtaskIsWontDo,
		toggleGoalRecordCompletion,
		updateSubtaskInGoal,
		type GoalDraft,
		type GoalRecord,
		type SubtaskDraft,
		type SubtaskRecord
	} from '$lib/features/goals';
	import { appState, uiState } from '$lib/stores';
	import GoalsAnalytics from './GoalsAnalytics.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import IconButton from '$lib/components/ui/IconButton.svelte';
	import Chip from '$lib/components/ui/Chip.svelte';
	import SectionLabel from '$lib/components/ui/SectionLabel.svelte';
	import Donut from '$lib/components/ui/Donut.svelte';
	import Tabs from '$lib/components/ui/Tabs.svelte';
	import Switch from '$lib/components/ui/Switch.svelte';
	import Modal from '$lib/components/ui/Modal.svelte';
	import Card from '$lib/components/ui/Card.svelte';

	const GOALS_TAB_ITEMS = [
		{ id: 'goals', label: 'Goals & tasks' },
		{ id: 'calendar', label: 'Calendar' },
		{ id: 'analytics', label: 'Analytics' }
	] as const;

	interface GoalListRow {
		task: SubtaskRecord;
		depth: number;
		parentId: string | null;
	}

	interface GoalEditorState extends GoalDraft {
		peopleInput: string;
	}

	interface SubtaskEditorState {
		goalId: string;
		subtaskId: string | null;
		parentId: string | null;
		name: string;
		notes: string;
		deadline: string;
		completedAt: string;
		personIds: string[];
		peopleQuery: string;
	}

	let { forceCreate = false }: { forceCreate?: boolean } = $props();

	const goalRecords = $derived.by(() =>
		(appState.goals as GoalRecord[])
			.map((goal) => normalizeGoalRecord(goal))
			.sort((left, right) => {
				const leftDeadline = left.deadline || '9999-12-31';
				const rightDeadline = right.deadline || '9999-12-31';
				return (
					leftDeadline.localeCompare(rightDeadline) ||
					(left.name || '').localeCompare(right.name || '')
				);
			})
	);
	const categories = $derived(appState.cats);
	const peopleById = $derived.by(() => {
		const people =
			(appState.people as Array<{ id?: string; name?: string; relCat?: string }>) ?? [];
		const map: Record<string, { id?: string; name?: string; relCat?: string }> = {};
		for (const person of people) {
			if (!person?.id) continue;
			map[person.id] = person;
		}
		return map;
	});
	const editorGoalId = $derived(forceCreate ? 'new' : $page.url.searchParams.get('edit'));
	const highlightGoalId = $derived($page.url.searchParams.get('highlight'));
	const selectedGoal = $derived(
		editorGoalId && editorGoalId !== 'new'
			? (goalRecords.find((goal) => goal.id === editorGoalId) ?? null)
			: null
	);
	const editorOpen = $derived(forceCreate || editorGoalId === 'new' || !!selectedGoal);
	const groupedGoals = $derived.by(() => {
		const groups = new Map<string, GoalRecord[]>();
		for (const goal of goalRecords) {
			const key = goal.category || 'uncategorized';
			const bucket = groups.get(key) ?? [];
			bucket.push(goal);
			groups.set(key, bucket);
		}
		const grouped = Array.from(groups.entries()).map(([id, goals]) => {
			const byId = categories.find((c) => c.id === id);
			const byName = !byId ? categories.find((c) => c.name === id) : null;
			const resolved = byId ?? byName;
			return {
				id,
				name: resolved?.name ?? (id === 'uncategorized' ? 'Uncategorized' : id),
				color: resolved?.color ?? '#8e8b84',
				goals
			};
		});
		const order = [
			'Physical Health',
			'Mental Health',
			'Personal Growth',
			'Social Life',
			'Uncategorized'
		];
		grouped.sort((a, b) => {
			const ai = order.indexOf(a.name);
			const bi = order.indexOf(b.name);
			const ap = ai === -1 ? 999 : ai;
			const bp = bi === -1 ? 999 : bi;
			if (ap !== bp) return ap - bp;
			return (a.name || '').localeCompare(b.name || '');
		});
		return grouped;
	});

	let expandedGoals = $state<Record<string, boolean>>({ ...uiState.expandGoals });
	let completedSectionOpen = $state(false);
	let goalSortMode = $state<'category' | 'deadline'>('category');
	let form = $state<GoalEditorState>(createEmptyForm());
	let subtaskEditor = $state<SubtaskEditorState | null>(null);
	let deletedGoalUndo = $state<{ goal: GoalRecord; timer: ReturnType<typeof setTimeout> } | null>(
		null
	);
	let deletedSubtaskUndo = $state<{
		goalId: string;
		previousGoal: GoalRecord;
		timer: ReturnType<typeof setTimeout>;
	} | null>(null);
	let propagatePrompt = $state<{
		goalId: string;
		subtaskCount: number;
		peopleTagged: string[];
	} | null>(null);

	$effect(() => {
		const hId = highlightGoalId;
		if (!hId) return;
		const goal = goalRecords.find((g) => g.id === hId);
		if (!goal) return;
		untrack(() => {
			const isComplete = isGoalComplete(goal);
			if (isComplete) completedSectionOpen = true;
			expandedGoals = { ...expandedGoals, [hId]: true };
		});
		tick().then(() => {
			requestAnimationFrame(() => {
				const el = document.querySelector(`[data-goal-id="${hId}"]`);
				if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
			});
		});
	});

	function isGoalComplete(goal: GoalRecord): boolean {
		const progress = calculateGoalProgress(goal);
		return (
			goal.done ||
			(Number(progress.total) > 0 && Number(progress.completed) === Number(progress.total))
		);
	}

	function isGoalWontDo(goal: GoalRecord): boolean {
		return goal.wontDo === true;
	}

	/** Active for due/overdue pressure (excludes completed and won't-do parent goals) */
	function isGoalDueActive(goal: GoalRecord): boolean {
		return !isGoalComplete(goal) && !isGoalWontDo(goal);
	}

	const allCompletedGoals = $derived.by(() => {
		const result: Array<{ goal: GoalRecord; group: (typeof groupedGoals)[number] }> = [];
		for (const group of groupedGoals) {
			for (const goal of group.goals) {
				if (isGoalComplete(goal)) result.push({ goal, group });
			}
		}
		return result;
	});

	const sortedGoalsList = $derived.by(() => {
		const active: Array<{ goal: GoalRecord; group: (typeof groupedGoals)[number] }> = [];
		for (const group of groupedGoals) {
			for (const goal of group.goals) {
				if (!isGoalComplete(goal) && !isGoalWontDo(goal)) active.push({ goal, group });
			}
		}
		if (goalSortMode === 'deadline') {
			active.sort((a, b) => {
				const da = a.goal.deadline || '9999-12-31';
				const db = b.goal.deadline || '9999-12-31';
				return da.localeCompare(db);
			});
		}
		return active;
	});

	// ─── Calendar subtab ────────────────────────────────────────────────────────
	let goalsSubtab = $state<'goals' | 'calendar' | 'analytics'>('goals');
	let calYear = $state(new Date().getFullYear());
	let calMonth = $state(new Date().getMonth()); // 0-11
	let calYearView = $state(false);

	type CalItem = {
		id: string;
		goalId: string;
		name: string;
		type: 'goal' | 'subtask';
		goalName: string;
		done: boolean;
		deadline: string;
		color: string;
	};

	const calendarItems = $derived.by((): CalItem[] => {
		const items: CalItem[] = [];
		function getCatColor(goal: GoalRecord): string {
			if (!goal.category) return 'var(--b500, #2b6cb0)';
			const cat = categories.find((c) => c.id === goal.category || c.name === goal.category);
			return cat?.color ?? 'var(--b500, #2b6cb0)';
		}
		function addSubtasks(
			subtasks: SubtaskRecord[],
			goalId: string,
			goalName: string,
			color: string
		) {
			for (const st of subtasks ?? []) {
				if (st.deadline && subtaskIsActive(st))
					items.push({
						id: st.id ?? '',
						goalId,
						name: st.name || st.text || '',
						type: 'subtask',
						goalName,
						done: st.status === 'done',
						deadline: st.deadline,
						color
					});
				if (st.subtasks?.length) addSubtasks(st.subtasks, goalId, goalName, color);
			}
		}
		for (const goal of goalRecords) {
			const color = getCatColor(goal);
			if (goal.deadline && !isGoalWontDo(goal))
				items.push({
					id: goal.id,
					goalId: goal.id,
					name: goal.name || '',
					type: 'goal',
					goalName: goal.name || '',
					done: goal.done,
					deadline: goal.deadline,
					color
				});
			addSubtasks(goal.subtasks ?? [], goal.id, goal.name || '', color);
		}
		return items;
	});

	const calendarByDate = $derived.by(() => {
		const map: Record<string, CalItem[]> = {};
		for (const item of calendarItems) (map[item.deadline] ??= []).push(item);
		return map;
	});

	const calGrid = $derived.by(() => {
		const firstDow = new Date(calYear, calMonth, 1).getDay();
		const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
		const todayStr = (() => {
			const d = new Date();
			return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
		})();
		const cells: Array<{
			date: string | null;
			day: number | null;
			isToday: boolean;
			items: CalItem[];
		}> = [];
		for (let i = 0; i < firstDow; i++)
			cells.push({ date: null, day: null, isToday: false, items: [] });
		for (let d = 1; d <= daysInMonth; d++) {
			const dateStr = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
			cells.push({
				date: dateStr,
				day: d,
				isToday: dateStr === todayStr,
				items: calendarByDate[dateStr] ?? []
			});
		}
		return cells;
	});

	function calPrev() {
		if (calMonth === 0) {
			calMonth = 11;
			calYear--;
		} else calMonth--;
	}
	function calNext() {
		if (calMonth === 11) {
			calMonth = 0;
			calYear++;
		} else calMonth++;
	}
	function calToday() {
		calMonth = new Date().getMonth();
		calYear = new Date().getFullYear();
	}
	function localDay(): string {
		const d = new Date();
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	}
	function fmtDeadline(deadline: string): string {
		const d = new Date(deadline + 'T12:00:00');
		const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
		if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
		return d.toLocaleDateString('en-US', opts);
	}
	function fmtCompletedAt(raw: number | string): string {
		const d =
			typeof raw === 'number'
				? new Date(raw)
				: new Date(raw.length > 10 ? raw.slice(0, 10) + 'T12:00:00' : raw + 'T12:00:00');
		if (isNaN(d.getTime())) return '';
		return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
	}
	const subtaskModalOpen = $derived(subtaskEditor !== null);
	const subtaskModalGoal = $derived.by(() => {
		const editor = subtaskEditor;
		return editor ? (goalRecords.find((g) => g.id === editor.goalId) ?? null) : null;
	});

	$effect(() => {
		uiState.expandGoals = expandedGoals;
	});

	$effect(() => {
		if (forceCreate || editorGoalId === 'new') {
			const prefillPerson = $page.url.searchParams.get('person');
			const prefillTitle = $page.url.searchParams.get('title');
			const prefillDeadline = $page.url.searchParams.get('deadline');
			const prefillCategory = $page.url.searchParams.get('category');
			const emptyForm = createEmptyForm();
			if (prefillTitle) emptyForm.name = prefillTitle;
			if (prefillDeadline) emptyForm.deadline = prefillDeadline;
			if (prefillPerson && appState.people.some((p) => 'id' in p && p.id === prefillPerson)) {
				emptyForm.peopleTagged = [prefillPerson];
			}
			if (prefillCategory) {
				const cat = categories.find(
					(c) => c.id === prefillCategory || c.name.toLowerCase() === prefillCategory.toLowerCase()
				);
				if (cat) emptyForm.category = cat.id;
			}
			form = emptyForm;
			goalPeopleQuery = '';
			return;
		}
		if (selectedGoal) {
			form = createFormFromGoal(selectedGoal);
			goalPeopleQuery = '';
		}
	});

	function createEmptyForm(): GoalEditorState {
		return {
			name: '',
			deadline: '',
			category: '',
			color: 0,
			peopleTagged: [],
			peopleInput: '',
			description: ''
		};
	}

	function createFormFromGoal(goal: GoalRecord): GoalEditorState {
		return {
			id: goal.id,
			name: goal.name,
			deadline: goal.deadline,
			category: goal.category,
			color: goal.color,
			peopleTagged: goal.peopleTagged,
			peopleInput: goal.peopleTagged.join(', '),
			description: goal.desc ?? '',
			completedAtDate: goal.completedAt ? new Date(goal.completedAt).toISOString().slice(0, 10) : ''
		};
	}

	function parsePeopleIds(value: string): string[] {
		return [
			...new Set(
				value
					.split(',')
					.map((part) => part.trim())
					.filter(Boolean)
			)
		];
	}

	function goToList(): void {
		goto(resolve('/goals'), { replaceState: true, noScroll: true, keepFocus: true });
	}

	function openCreate(): void {
		goto(resolve('/goals/new'), { noScroll: true, keepFocus: true });
	}

	async function openEdit(goalId: string, focusCompletedAt = false): Promise<void> {
		const nextUrl = new URL($page.url);
		nextUrl.pathname = resolve('/goals');
		nextUrl.searchParams.set('edit', goalId);
		await goto(nextUrl, { noScroll: true, keepFocus: true });
		await tick();
		requestAnimationFrame(() => {
			if (focusCompletedAt) {
				const el = document.getElementById('goal-completed-at');
				if (el) {
					el.scrollIntoView({ behavior: 'smooth', block: 'center' });
					(el as HTMLInputElement).focus();
				}
			} else {
				const editor = document.querySelector('.goal-editor');
				if (editor) {
					editor.scrollIntoView({ behavior: 'smooth', block: 'start' });
					window.scrollTo({ top: 0, behavior: 'smooth' });
				}
			}
		});
	}

	function saveGoal(): void {
		const isEdit = !!form.id;
		const originalGoal = isEdit ? goalRecords.find((g) => g.id === form.id) : null;
		appState.goals = saveGoalRecord(goalRecords, {
			id: form.id,
			name: form.name,
			deadline: form.deadline,
			category: form.category,
			color: form.color,
			peopleTagged: form.peopleTagged,
			description: form.description,
			completedAtDate: form.completedAtDate
		}) as typeof appState.goals;
		// y3wp: propagate person tags to subtasks if changed on existing goal
		if (isEdit && originalGoal && originalGoal.subtasks?.length) {
			const origSet = new Set(originalGoal.peopleTagged ?? []);
			const newSet = new Set(form.peopleTagged);
			const changed = origSet.size !== newSet.size || ![...origSet].every((p) => newSet.has(p));
			if (changed) {
				propagatePrompt = {
					goalId: form.id ?? '',
					subtaskCount: originalGoal.subtasks.length,
					peopleTagged: [...form.peopleTagged]
				};
			}
		}
		// cmzv: move auto-logged social entries if completedAt date changed
		if (isEdit && originalGoal && originalGoal.completedAt && form.completedAtDate) {
			const oldDateKey = new Date(originalGoal.completedAt).toISOString().slice(0, 10);
			if (oldDateKey !== form.completedAtDate) {
				moveAutoLoggedEntries(
					originalGoal.name || '',
					originalGoal.peopleTagged ?? [],
					oldDateKey,
					form.completedAtDate
				);
			}
		}
		goalPeopleQuery = '';
		goToList();
	}

	function applyPropagation(): void {
		if (!propagatePrompt) return;
		const { goalId, peopleTagged } = propagatePrompt;
		function propagatePeople(subtasks: any[]): any[] {
			return subtasks.map((st: any) => ({
				...st,
				personIds: [...peopleTagged],
				subtasks: st.subtasks?.length ? propagatePeople(st.subtasks) : (st.subtasks ?? [])
			}));
		}
		appState.goals = (appState.goals as GoalRecord[]).map((g) =>
			g.id === goalId ? { ...g, subtasks: propagatePeople(g.subtasks ?? []) } : g
		) as typeof appState.goals;
		propagatePrompt = null;
	}

	function deleteGoal(goalId: string): void {
		const removed = goalRecords.find((goal) => goal.id === goalId);
		appState.goals = goalRecords.filter((goal) => goal.id !== goalId) as typeof appState.goals;
		if (selectedGoal?.id === goalId || forceCreate) {
			goToList();
		}
		if (removed) {
			if (deletedGoalUndo) clearTimeout(deletedGoalUndo.timer);
			const timer = setTimeout(() => {
				deletedGoalUndo = null;
			}, 6000);
			deletedGoalUndo = { goal: removed, timer };
		}
	}

	function undoDeleteGoal(): void {
		if (!deletedGoalUndo) return;
		clearTimeout(deletedGoalUndo.timer);
		appState.goals = [
			...(appState.goals as GoalRecord[]),
			deletedGoalUndo.goal
		] as typeof appState.goals;
		deletedGoalUndo = null;
	}

	function undoDeleteSubtask(): void {
		if (!deletedSubtaskUndo) return;
		const undoState = deletedSubtaskUndo;
		clearTimeout(deletedSubtaskUndo.timer);
		appState.goals = goalRecords.map((g) =>
			g.id === undoState.goalId ? undoState.previousGoal : g
		) as typeof appState.goals;
		deletedSubtaskUndo = null;
	}

	// 81cu: detect action keywords in task name for auto-logging
	function detectSocialType(text: string): 'saw' | 'called' | 'texted' | null {
		const lower = text.toLowerCase();
		// Check call/text FIRST — they're more specific keywords
		if (/\b(call|called|phone|facetime|zoom|video\s*chat)\b/.test(lower)) return 'called';
		if (/\b(text|texted|message|messaged|dm|chat)\b/.test(lower)) return 'texted';
		if (
			/\b(see|saw|hang\s*out|hangout|met|visit|meet|dinner|lunch|coffee|brunch|party|birthday|celebrate)\b/.test(
				lower
			)
		)
			return 'saw';
		return null;
	}

	function moveAutoLoggedEntries(
		taskName: string,
		personIds: string[],
		oldDate: string,
		newDate: string
	): void {
		if (oldDate === newDate || !personIds.length) return;
		const socialType = detectSocialType(taskName);
		if (!socialType) return;
		const social = appState.social as unknown as Record<string, any[]>;
		if (!Array.isArray(social[oldDate])) return;
		const toMove: any[] = [];
		social[oldDate] = social[oldDate].filter((e: any) => {
			if (
				personIds.includes(e.personId) &&
				e.type === socialType &&
				e.note?.startsWith('Auto-logged from goal:')
			) {
				toMove.push(e);
				return false;
			}
			return true;
		});
		if (!toMove.length) return;
		if (!Array.isArray(social[newDate])) social[newDate] = [];
		for (const entry of toMove) {
			const exists = social[newDate].some(
				(e: any) => e.personId === entry.personId && e.type === socialType
			);
			if (!exists) social[newDate].push(entry);
		}
	}

	function removeAutoLoggedEntries(taskName: string, personIds: string[]): void {
		if (!personIds.length) return;
		const socialType = detectSocialType(taskName);
		if (!socialType) return;
		const social = appState.social as unknown as Record<string, any[]>;
		for (const dateKey of Object.keys(social)) {
			if (!Array.isArray(social[dateKey])) continue;
			social[dateKey] = social[dateKey].filter(
				(e: any) =>
					!(
						personIds.includes(e.personId) &&
						e.type === socialType &&
						e.note?.startsWith('Auto-logged from goal:')
					)
			);
		}
	}

	function autoLogFromCompletion(
		taskName: string,
		personIds: string[],
		completedDate?: number
	): void {
		if (!personIds.length) return;
		const socialType = detectSocialType(taskName);
		if (!socialType) return;
		const dateKey = completedDate
			? new Date(completedDate).toISOString().slice(0, 10)
			: new Date().toISOString().slice(0, 10);
		const social = appState.social as unknown as Record<string, any[]>;
		if (!Array.isArray(social[dateKey])) social[dateKey] = [];
		const sessionId = personIds.length > 1 ? `sess_${Date.now().toString(36)}` : undefined;
		for (const pid of personIds) {
			// 0vx2: only skip if an auto-logged entry from a goal already exists; manual sessions should not block goal logging
			const exists = social[dateKey].some(
				(e: any) =>
					e.personId === pid &&
					e.type === socialType &&
					e.note?.startsWith('Auto-logged from goal:')
			);
			if (!exists) {
				social[dateKey].push({
					personId: pid,
					type: socialType,
					rating: 0,
					note: `Auto-logged from goal: ${taskName}`,
					sessionId
				});
			}
		}
	}

	function toggleGoal(goalId: string, targetId?: string): void {
		const oldGoal = goalRecords.find((g) => g.id === goalId);
		appState.goals = goalRecords.map((goal) =>
			goal.id === goalId ? toggleGoalRecordCompletion(goal, targetId) : goal
		) as typeof appState.goals;
		// 81cu: auto-create social log if task has person + action word
		if (oldGoal) {
			const newGoal = (appState.goals as GoalRecord[]).find((g) => g.id === goalId);
			if (!newGoal) return;
			if (targetId && targetId !== goalId) {
				const oldSub = getSubtaskById(oldGoal, targetId);
				const newSub = newGoal ? getSubtaskById(newGoal, targetId) : null;
				if (
					oldSub &&
					newSub &&
					(oldSub as any).status !== 'done' &&
					(newSub as any).status === 'done'
				) {
					const pids = Array.isArray((newSub as any).personIds)
						? (newSub as any).personIds
						: (newGoal.peopleTagged ?? []);
					autoLogFromCompletion(newSub.name || '', pids, (newSub as any).completedAt);
				} else if (
					oldSub &&
					newSub &&
					(oldSub as any).status === 'done' &&
					(newSub as any).status !== 'done'
				) {
					const pids = Array.isArray((oldSub as any).personIds)
						? (oldSub as any).personIds
						: (oldGoal.peopleTagged ?? []);
					removeAutoLoggedEntries(oldSub.name || '', pids);
				}
			} else if (!oldGoal.done && newGoal.done) {
				autoLogFromCompletion(newGoal.name || '', newGoal.peopleTagged ?? []);
			} else if (oldGoal.done && !newGoal.done) {
				removeAutoLoggedEntries(newGoal.name || '', newGoal.peopleTagged ?? []);
			}
		}
	}

	function markSubtaskWontDo(goalId: string, subtaskId: string): void {
		appState.goals = goalRecords.map((goal) =>
			goal.id === goalId ? setSubtaskWontDo(goal, subtaskId) : goal
		) as typeof appState.goals;
	}

	function restoreSubtaskRow(goalId: string, subtaskId: string): void {
		appState.goals = goalRecords.map((goal) =>
			goal.id === goalId ? restoreSubtaskInGoal(goal, subtaskId) : goal
		) as typeof appState.goals;
	}

	function markGoalWontDo(goalId: string): void {
		appState.goals = goalRecords.map((goal) =>
			goal.id === goalId ? setGoalWontDo(goal) : goal
		) as typeof appState.goals;
	}

	function restoreParentGoal(goalId: string): void {
		appState.goals = goalRecords.map((goal) =>
			goal.id === goalId ? restoreGoal(goal) : goal
		) as typeof appState.goals;
	}

	function toggleExpand(goalId: string): void {
		expandedGoals = { ...expandedGoals, [goalId]: !expandedGoals[goalId] };
	}

	function isExpanded(goalId: string): boolean {
		return expandedGoals[goalId] ?? false;
	}

	function flattenRows(
		subtasks: SubtaskRecord[],
		depth = 0,
		parentId: string | null = null
	): GoalListRow[] {
		const sorted = [...subtasks].sort((a, b) => {
			const rank = (s: SubtaskRecord['status']) =>
				s === 'done' ? 2 : s === 'wont_do' ? 1 : 0;
			const ar = rank(a.status);
			const br = rank(b.status);
			if (ar !== br) return ar - br;
			// Among active tasks: sort by deadline ascending (no deadline = last)
			if (subtaskIsActive(a) && subtaskIsActive(b)) {
				const ad = a.deadline || '9999-12-31';
				const bd = b.deadline || '9999-12-31';
				if (ad !== bd) return ad < bd ? -1 : 1;
			}
			return 0;
		});
		return sorted.flatMap((task) => [
			{ task, depth, parentId },
			...flattenRows(task.subtasks as SubtaskRecord[], depth + 1, task.id)
		]);
	}

	function personLabel(personId: string): string {
		const person = peopleById[personId];
		if (!person?.name) return personId || 'Person';
		return person.name;
	}

	function personFirstName(personId: string): string {
		const label = personLabel(personId).trim();
		if (!label) return 'Person';
		return label.split(/\s+/)[0] || label;
	}

	function personInitials(personId: string): string {
		const bits = personLabel(personId).trim().split(/\s+/).filter(Boolean);
		if (!bits.length) return '?';
		if (bits.length === 1) return bits[0].slice(0, 1).toUpperCase();
		return `${bits[0].slice(0, 1)}${bits[1].slice(0, 1)}`.toUpperCase();
	}

	function personColor(personId: string): string {
		const rel = String(peopleById[personId]?.relCat || '').toLowerCase();
		if (rel.includes('partner')) return '#7F77DD';
		if (rel.includes('close')) return '#BA7517';
		if (rel.includes('family')) return '#378ADD';
		if (rel.includes('friend')) return '#D4537E';
		if (rel.includes('cowork') || rel.includes('work')) return '#639922';
		if (rel.includes('acquain')) return '#D85A30';
		if (rel.includes('mentor')) return '#1D9E75';
		return '#8e8b84';
	}

	function visibleGoalPeople(personIds: string[], max = 3): string[] {
		return [...new Set(personIds || [])].slice(0, max);
	}

	let goalPeopleQuery = $state('');

	function toggleGoalPerson(personId: string): void {
		const idx = form.peopleTagged.indexOf(personId);
		if (idx >= 0) {
			form.peopleTagged = form.peopleTagged.filter((id) => id !== personId);
		} else {
			form.peopleTagged = [...form.peopleTagged, personId];
		}
		form.peopleInput = form.peopleTagged.join(', ');
	}

	const allPeopleSorted = $derived.by(() => {
		const people = (appState.people as Array<{ id: string; name: string; relCat?: string }>) ?? [];
		return [...people].sort((a, b) =>
			(a.name || '')
				.split(/\s+/)[0]
				.localeCompare((b.name || '').split(/\s+/)[0], undefined, { sensitivity: 'base' })
		);
	});

	const goalPeopleSuggestions = $derived.by(() => {
		const q = goalPeopleQuery.trim().toLowerCase();
		if (!q) return [];
		const taggedSet = new Set(form.peopleTagged);
		return allPeopleSorted.filter((p) => {
			if (taggedSet.has(p.id)) return false;
			const name = (p.name || '').toLowerCase();
			const first = name.split(/\s+/)[0];
			return name.includes(q) || first.includes(q);
		});
	});

	const goalPeopleTaggedList = $derived.by(() => {
		return form.peopleTagged
			.map((id) => allPeopleSorted.find((p) => p.id === id))
			.filter((p): p is (typeof allPeopleSorted)[0] => !!p);
	});

	const CATCOLS = [
		'#639922',
		'#1D9E75',
		'#378ADD',
		'#7F77DD',
		'#D4537E',
		'#D85A30',
		'#BA7517'
	] as const;
	let showNewCatInline = $state(false);
	let newCatName = $state('');
	let newCatColorIdx = $state(0);

	function addCatFromGoal(): void {
		const name = newCatName.trim();
		if (!name) return;
		const exists = categories.some((c) => c.name.toLowerCase() === name.toLowerCase());
		if (exists) return;
		const id = 'c' + Date.now();
		const color = CATCOLS[newCatColorIdx] ?? CATCOLS[0];
		appState.cats = [...appState.cats, { id, name, color }];
		form.category = id;
		newCatName = '';
		newCatColorIdx = 0;
		showNewCatInline = false;
	}

	function openAddSubtask(goalId: string, parentId: string | null = null): void {
		const goal = goalRecords.find((g) => g.id === goalId);
		const goalPeople: string[] = goal?.peopleTagged ?? (goal as any)?.personIds ?? [];
		const parentPeople: string[] =
			parentId && goal ? ((getSubtaskById(goal, parentId) as any)?.personIds ?? []) : [];
		const inheritedIds = [...new Set([...goalPeople, ...parentPeople])];
		subtaskEditor = {
			goalId,
			subtaskId: null,
			parentId,
			name: '',
			notes: '',
			deadline: goal?.deadline ?? '',
			completedAt: '',
			personIds: inheritedIds,
			peopleQuery: ''
		};
	}

	function openEditSubtask(goalId: string, subtaskId: string): void {
		const goal = goalRecords.find((g) => g.id === goalId);
		const subtask = goal ? getSubtaskById(goal, subtaskId) : null;
		if (!subtask) return;
		subtaskEditor = {
			goalId,
			subtaskId,
			parentId: null,
			name: subtask.name,
			notes: subtask.notes ?? '',
			deadline: subtask.deadline ?? '',
			completedAt: (subtask as any).completedAt
				? new Date((subtask as any).completedAt).toISOString().slice(0, 10)
				: '',
			personIds: (subtask as any).personIds ?? [],
			peopleQuery: ''
		};
	}

	function cancelSubtaskEdit(): void {
		subtaskEditor = null;
	}

	function saveSubtask(): void {
		const editor = subtaskEditor;
		if (!editor || !editor.name.trim()) return;
		const goal = goalRecords.find((g) => g.id === editor.goalId);
		if (!goal) {
			subtaskEditor = null;
			return;
		}
		// k7c5: detect completedAt date change for auto-log entry migration
		const oldSub = editor.subtaskId ? getSubtaskById(goal, editor.subtaskId) : null;
		const oldCompletedAt = (oldSub as any)?.completedAt;
		const draft: SubtaskDraft = {
			name: editor.name.trim(),
			notes: editor.notes.trim(),
			deadline: editor.deadline,
			personIds: editor.personIds,
			...(editor.subtaskId ? { completedAt: editor.completedAt } : {})
		};
		let updatedGoal: GoalRecord;
		if (editor.subtaskId) {
			updatedGoal = updateSubtaskInGoal(goal, editor.subtaskId, draft);
		} else {
			updatedGoal = addSubtaskToGoal(goal, editor.parentId, draft);
		}
		appState.goals = [
			...goalRecords.map((g) => (g.id === goal.id ? updatedGoal : g))
		] as typeof appState.goals;
		// k7c5: move auto-logged entries if subtask completedAt changed
		if (editor.subtaskId && oldCompletedAt && editor.completedAt) {
			const oldDateKey = new Date(oldCompletedAt).toISOString().slice(0, 10);
			const newDateKey = editor.completedAt; // already YYYY-MM-DD from date input
			if (oldDateKey !== newDateKey) {
				// Use subtask's explicit personIds (even if empty); don't default to goal
				const pids = editor.personIds;
				moveAutoLoggedEntries(editor.name.trim(), pids, oldDateKey, newDateKey);
				// 6unr: also ensure entry exists at new date in case old entry wasn't found (deleted/edited)
				autoLogFromCompletion(
					editor.name.trim(),
					pids,
					new Date(editor.completedAt + 'T12:00:00').getTime()
				);
			}
		} else if (editor.subtaskId && !oldCompletedAt && editor.completedAt) {
			// 6unr: subtask was not completed before; create log at new completion date
			// Use subtask's explicit personIds (even if empty); don't default to goal
			const pids = editor.personIds;
			const updatedSub = getSubtaskById(
				(appState.goals as GoalRecord[]).find((g) => g.id === goal.id) ?? goal,
				editor.subtaskId
			);
			if (updatedSub && (updatedSub as any).status === 'done') {
				autoLogFromCompletion(
					editor.name.trim(),
					pids,
					new Date(editor.completedAt + 'T12:00:00').getTime()
				);
			}
		}
		// bicr: update main goal completedAt to latest subtask completedAt
		// 6u4m: always sync parent goal completedAt to latest subtask date after any subtask edit
		if (editor.subtaskId) {
			const goalAfter = (appState.goals as GoalRecord[]).find((g) => g.id === editor.goalId);
			if (goalAfter && goalAfter.done) {
				const latestMs = latestSubtaskCompletedMs(goalAfter.subtasks as any[]) || Date.now();
				if (goalAfter.completedAt !== latestMs) {
					appState.goals = (appState.goals as GoalRecord[]).map((g) =>
						g.id === editor.goalId ? { ...g, completedAt: latestMs } : g
					) as typeof appState.goals;
				}
			}
		}
		subtaskEditor = null;
	}

	function deleteSubtask(goalId: string, subtaskId: string): void {
		const goal = goalRecords.find((g) => g.id === goalId);
		if (!goal) return;
		const previousGoal = goal;
		const updatedGoal = deleteSubtaskFromGoal(goal, subtaskId);
		appState.goals = goalRecords.map((g) =>
			g.id === goalId ? updatedGoal : g
		) as typeof appState.goals;
		if (deletedSubtaskUndo) clearTimeout(deletedSubtaskUndo.timer);
		const timer = setTimeout(() => {
			deletedSubtaskUndo = null;
		}, 6000);
		deletedSubtaskUndo = { goalId, previousGoal, timer };
	}

	// kit §2.3 — subtitle counts for PageTitle
	const openGoalsCount = $derived(goalRecords.filter((g) => isGoalDueActive(g)).length);

	const dueThisWeekCount = $derived(
		goalRecords.filter((g) => {
			if (!isGoalDueActive(g) || !g.deadline) return false;
			const dr = deadlineState(g.deadline).daysRemaining;
			return dr !== null && dr >= 0 && dr <= 7;
		}).length
	);

	const overdueGoalsCount = $derived(
		goalRecords.filter(
			(g) => isGoalDueActive(g) && g.deadline && deadlineState(g.deadline).tone === 'overdue'
		).length
	);

	const avgGoalProgress = $derived.by(() => {
		const active = goalRecords.filter((g) => isGoalDueActive(g));
		if (!active.length) return 0;
		const total = active.reduce((sum, g) => sum + calculateGoalProgress(g).percent, 0);
		return Math.round(total / active.length);
	});

	let filterCat = $state<string>('all');

	const filteredGroupedGoals = $derived(
		filterCat === 'all'
			? groupedGoals
			: groupedGoals.filter((grp) => grp.id === filterCat || grp.name === filterCat)
	);

	type GoalWithGroup = { goal: GoalRecord; group: (typeof groupedGoals)[number] };

	const activeGoalsWithGroup = $derived.by((): GoalWithGroup[] => {
		const items: GoalWithGroup[] = [];
		for (const group of filteredGroupedGoals) {
			for (const goal of group.goals) {
				if (!isGoalComplete(goal) && !isGoalWontDo(goal)) items.push({ goal, group });
			}
		}
		return items;
	});

	const wontDoGoalsWithGroup = $derived.by((): GoalWithGroup[] => {
		const items: GoalWithGroup[] = [];
		for (const group of filteredGroupedGoals) {
			for (const goal of group.goals) {
				if (isGoalWontDo(goal)) items.push({ goal, group });
			}
		}
		return items;
	});

	const statusSections = $derived.by(() => {
		const urgent: GoalWithGroup[] = [];
		const onTrack: GoalWithGroup[] = [];
		const noDeadline: GoalWithGroup[] = [];
		for (const item of activeGoalsWithGroup) {
			const { goal } = item;
			if (isGoalWontDo(goal)) continue;
			if (!goal.deadline) {
				noDeadline.push(item);
				continue;
			}
			const dr = deadlineState(goal.deadline).daysRemaining;
			if (dr === null || dr <= 7) urgent.push(item);
			else onTrack.push(item);
		}
		return [
			{ id: 'urgent', label: 'NEEDS ATTENTION · DUE ≤ 7D', items: urgent },
			{ id: 'on-track', label: 'ON TRACK', items: onTrack },
			{ id: 'no-deadline', label: 'NO DEADLINE', items: noDeadline }
		].filter((section) => section.items.length > 0);
	});

	const dueThisWeekGoals = $derived(
		goalRecords
			.filter((g) => isGoalDueActive(g) && g.deadline)
			.map((goal) => ({ goal, dr: deadlineState(goal.deadline).daysRemaining }))
			.filter((row) => row.dr !== null && row.dr >= 0 && row.dr <= 7)
			.sort((a, b) => (a.dr ?? 99) - (b.dr ?? 99))
			.slice(0, 5)
	);

	const birthdayAutoGoal = $derived(
		goalRecords.find((g) => g.importantDateKey?.includes(':birthday:'))
	);

	const keptGoalsCount = $derived(allCompletedGoals.length);
</script>

<div class="goals-page">
	{#snippet subtaskWontDoAction(goalId: string, subtaskId: string)}
		<button
			type="button"
			class="ibtn goal-wont-do-icon info-tip"
			data-tip="Won't do"
			aria-label="Won't do"
			onclick={(e: MouseEvent) => {
				e.stopPropagation();
				markSubtaskWontDo(goalId, subtaskId);
			}}
		>
			<span class="goal-wont-do-icon__glyph" aria-hidden="true">⊘</span>
		</button>
	{/snippet}

	<!-- ─── Phase 6: Goals header ─── -->
	<div class="gl-header">
		<div class="gl-header-left">
			<SectionLabel>GOALS</SectionLabel>
			<h1 class="gl-h1" style:font-family="var(--sf)">
				{openGoalsCount} bet{openGoalsCount !== 1 ? 's' : ''} in motion<span class="gl-period"
					>.</span
				>
			</h1>
			<p class="gl-sub" style:font-family="var(--sf)">
				Quarterly horizon. Edit, archive, retire — but don't pretend.
			</p>
		</div>
		<div class="gl-header-right">
			<Button kind="secondary" onclick={() => (goalsSubtab = 'analytics')}>Quarterly review</Button>
			<Button kind="primary" onclick={openCreate}>+ New goal</Button>
		</div>
	</div>

	{#if !editorOpen}
		<Tabs
			tabs={[...GOALS_TAB_ITEMS]}
			value={goalsSubtab}
			onchange={(id) => (goalsSubtab = id as typeof goalsSubtab)}
		/>
	{/if}

	{#if goalsSubtab === 'calendar' && !editorOpen}
		<div class="soc-cal-wrap goals-cal-wrap">
			<div class="goals-cal-view-toggle">
				<span class="pa-range-lbl">View</span>
				<Switch
					options={[
						{ id: 'month', label: 'Month' },
						{ id: 'year', label: 'Full year' }
					]}
					value={calYearView ? 'year' : 'month'}
					onchange={(id) => (calYearView = id === 'year')}
				/>
			</div>
			{#if !calYearView}
				<div class="soc-cal-nav">
					<button type="button" class="btns" onclick={calPrev} aria-label="Previous month"
						>← Prev</button
					>
					<div class="soc-cal-nav-center">
						<strong class="soc-cal-nav-title" style:font-family="var(--sf)"
							>{new Date(calYear, calMonth, 1).toLocaleDateString('en-US', {
								month: 'long',
								year: 'numeric'
							})}</strong
						>
						<button type="button" class="btnp soc-cal-today-btn" onclick={calToday}>Today</button>
					</div>
					<button type="button" class="btns" onclick={calNext} aria-label="Next month"
						>Next →</button
					>
				</div>
				<div class="soc-cal-dow-row">
					{#each ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as dow (dow)}
						<div class="soc-cal-dow">{dow}</div>
					{/each}
				</div>
				<div class="soc-cal-grid goals-cal-grid">
					{#each calGrid as cell, ci (cell.date ?? `empty-${ci}`)}
						{#if cell.day === null}
							<div class="soc-cal-cell soc-cal-cell--pad goals-cal-cell--pad"></div>
						{:else}
							{@const overduePills = cell.items.filter(
								(it) => !it.done && cell.date !== null && cell.date < localDay()
							)}
							{#if cell.items.length === 0 && cell.date}
								<button
									type="button"
									class="soc-cal-cell soc-cal-cell--in goals-cal-cell goals-cal-cell--empty-click"
									class:soc-cal-cell--today={cell.isToday}
									title="Create goal for this date"
									onclick={() =>
										goto(resolve('/goals/new') + '?deadline=' + cell.date, {
											noScroll: true,
											keepFocus: true
										})}
								>
									<div class="goals-cal-cell-top">
										<span class="soc-cal-cell-n">{cell.day}</span>
									</div>
								</button>
							{:else}
								<div
									class="soc-cal-cell soc-cal-cell--in goals-cal-cell"
									class:soc-cal-cell--today={cell.isToday}
									class:goals-cal-cell--has-items={cell.items.length > 0}
								>
									<div class="goals-cal-cell-top">
										<span class="soc-cal-cell-n">{cell.day}</span>
									</div>
									{#each cell.items as item, ii (item.id + '-' + ii)}
										{@const overdue = !item.done && cell.date !== null && cell.date < localDay()}
										<button
											type="button"
											class="goals-cal-item goals-cal-item--{item.type}{item.done
												? ' goals-cal-item--done'
												: overdue
													? ' goals-cal-item--overdue'
													: ''}"
											style="--goal-cal-color:{item.color}"
											title={item.type === 'subtask'
												? `${item.goalName} → ${item.name}`
												: item.name}
											onclick={() => openEdit(item.goalId)}>{item.name}</button
										>
									{/each}
								</div>
							{/if}
						{/if}
					{/each}
				</div>
				{#if calendarItems.length === 0}
					<p class="goals-cal-empty">
						No goals or tasks with due dates yet. Add deadlines to see them here.
					</p>
				{/if}
			{:else}
				<!-- Year view -->
				{@const SHORT_MO = [
					'Jan',
					'Feb',
					'Mar',
					'Apr',
					'May',
					'Jun',
					'Jul',
					'Aug',
					'Sep',
					'Oct',
					'Nov',
					'Dec'
				]}
				<div class="soc-cal-nav">
					<button type="button" class="btns" onclick={() => calYear--} aria-label="Previous year"
						>← {calYear - 1}</button
					>
					<div class="soc-cal-nav-center">
						<strong class="soc-cal-nav-title">{calYear}</strong>
						<button
							type="button"
							class="btnp soc-cal-today-btn"
							onclick={() => {
								calYear = new Date().getFullYear();
								calMonth = new Date().getMonth();
								calYearView = false;
							}}>Jump to current month</button
						>
					</div>
					<button type="button" class="btns" onclick={() => calYear++} aria-label="Next year"
						>{calYear + 1} →</button
					>
				</div>
				<div class="soc-cal-year-grid">
					{#each Array(12) as _, mi (mi)}
						{@const firstDayY = new Date(calYear, mi, 1)}
						{@const padDaysY = firstDayY.getDay()}
						{@const dimY = new Date(calYear, mi + 1, 0).getDate()}
						<div class="soc-cal-month-block">
							<div class="soc-cal-month-name">{SHORT_MO[mi]} {calYear}</div>
							<div class="soc-cal-dow-row">
								{#each ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as dow (dow)}<div
										class="soc-cal-dow soc-cal-dow--mini"
									>
										{dow}
									</div>{/each}
							</div>
							<div class="soc-cal-grid soc-cal-grid--mini">
								{#each Array(padDaysY) as _, pj (pj)}<div
										class="soc-cal-cell soc-cal-cell--pad soc-cal-cell--mini"
									></div>{/each}
								{#each Array(dimY) as _, j (j)}
									{@const dayNumY = j + 1}
									{@const dateStrY = `${calYear}-${String(mi + 1).padStart(2, '0')}-${String(dayNumY).padStart(2, '0')}`}
									{@const hasItems = (calendarByDate[dateStrY]?.length ?? 0) > 0}
									{@const allDone =
										hasItems && (calendarByDate[dateStrY] ?? []).every((it) => it.done)}
									<div
										class="soc-cal-cell soc-cal-cell--in soc-cal-cell--mini"
										class:soc-cal-cell--today={dateStrY === localDay()}
										class:goals-cal-year-cell--has={hasItems && !allDone}
										class:goals-cal-year-cell--done={allDone}
									>
										<span class="soc-cal-cell-n">{dayNumY}</span>{#if hasItems}<span
												class="goals-cal-year-dot"
											></span>{/if}
									</div>
								{/each}
								{#each Array((7 - ((padDaysY + dimY) % 7)) % 7) as _, tj (tj)}<div
										class="soc-cal-cell soc-cal-cell--pad soc-cal-cell--mini"
									></div>{/each}
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</div>
	{/if}

	{#if goalsSubtab === 'analytics' && !editorOpen}
		<GoalsAnalytics goals={goalRecords} />
	{/if}

	{#if editorOpen}
		<section class="card formwrap goal-editor">
			<div class="goal-editor-head">
				<div>
					<div class="sec-label sec-label--mt0">{form.id ? 'Edit goal' : 'New goal'}</div>
				</div>
			</div>

			<div class="field">
				<label for="goal-name">Goal name</label>
				<input
					id="goal-name"
					class="inp"
					bind:value={form.name}
					placeholder="e.g. Learn conversational Japanese"
				/>
			</div>

			<div class="goal-editor-grid">
				<div class="field">
					<label for="goal-category">Category</label>
					<div class="goal-cat-row">
						<select id="goal-category" class="inp" bind:value={form.category}>
							<option value="">Uncategorized</option>
							{#each categories as category (category.id)}
								<option value={category.id}>{category.name}</option>
							{/each}
						</select>
						<button
							type="button"
							class="btns ui-btn-dense"
							onclick={() => (showNewCatInline = !showNewCatInline)}>+ New category</button
						>
					</div>
					{#if showNewCatInline}
						<div class="goal-newcat-inline">
							<div class="goal-newcat-row">
								<input
									class="inp"
									type="text"
									bind:value={newCatName}
									placeholder="Category name"
								/>
								<div class="goal-newcat-swatches">
									{#each CATCOLS as col, i (i)}
										<button
											type="button"
											class="color-swatch"
											class:sel={newCatColorIdx === i}
											style="background:{col}"
											aria-label="Color {i}"
											onclick={() => (newCatColorIdx = i)}
										></button>
									{/each}
								</div>
								<button type="button" class="btnp ui-btn-dense" onclick={addCatFromGoal}>Add</button
								>
							</div>
						</div>
					{/if}
				</div>

				<div class="field">
					<label for="goal-deadline">Deadline</label>
					<input id="goal-deadline" class="inp" type="date" bind:value={form.deadline} />
					{#if form.deadline && form.deadline < localDay()}
						<p class="field-warning">⚠ This deadline is in the past.</p>
					{/if}
				</div>
				{#if selectedGoal}
					<div class="field">
						<label for="goal-completed-at">Completed on</label>
						<input
							id="goal-completed-at"
							class="inp"
							type="date"
							bind:value={form.completedAtDate}
							max={localDay()}
						/>
					</div>
				{/if}
			</div>

			<div class="field">
				<label for="goal-people">People</label>
				<input
					id="goal-people"
					class="inp"
					bind:value={goalPeopleQuery}
					placeholder="Search people to tag…"
					autocomplete="off"
				/>
				<div class="mood-people-picker">
					{#if goalPeopleTaggedList.length}
						<div class="mood-people-subhead">Selected ({goalPeopleTaggedList.length})</div>
						<div class="mood-people-chips mood-people-chips--filtered">
							{#each goalPeopleTaggedList as p (p.id)}
								<button
									type="button"
									class="pchip mood-pchip-12 sel"
									onclick={() => toggleGoalPerson(p.id)}
								>
									<span class="pchip-av pchip-av--dyn" style={`--pchip-bg:${personColor(p.id)}`}
										>{personInitials(p.id)}</span
									>
									{personFirstName(p.id)} ✓
								</button>
							{/each}
						</div>
					{/if}
					{#if goalPeopleQuery.trim() && goalPeopleSuggestions.length}
						<div class="mood-people-subhead">Matches</div>
						<div class="mood-people-chips mood-people-chips--filtered">
							{#each goalPeopleSuggestions as p (p.id)}
								<button
									type="button"
									class="pchip mood-pchip-12"
									onclick={() => toggleGoalPerson(p.id)}
								>
									<span class="pchip-av pchip-av--dyn" style={`--pchip-bg:${personColor(p.id)}`}
										>{personInitials(p.id)}</span
									>
									{personFirstName(p.id)}
								</button>
							{/each}
						</div>
					{/if}
				</div>
			</div>
			{#if !allPeopleSorted.length}
				<p class="mood-people-subhead">
					No people yet. <a href={resolve('/social') + '?new_person=1'} class="text-link"
						>Add a person →</a
					>
				</p>
			{/if}

			<div class="field">
				<label for="goal-description">Notes</label>
				<textarea
					id="goal-description"
					class="inp"
					rows="3"
					bind:value={form.description}
					placeholder="Optional context or success criteria"
				></textarea>
			</div>

			<div class="form-actions">
				<button type="button" class="btnp" onclick={saveGoal} disabled={!form.name.trim()}
					>Save goal</button
				>
				<button type="button" class="btns" onclick={goToList}>Cancel</button>
				{#if form.id}
					<button
						type="button"
						class="btns btns--danger-outline"
						onclick={() => deleteGoal(form.id!)}>Delete</button
					>
				{/if}
			</div>
		</section>
	{/if}

	{#if goalRecords.length === 0}
		<div class="empty-state">
			<span class="empty-state-icon">🎯</span>
			No goals yet.<br />
			<span
				class="empty-link"
				role="button"
				tabindex="0"
				onclick={openCreate}
				onkeydown={(event) => event.key === 'Enter' && openCreate()}>+ New goal</span
			>
		</div>
	{:else if goalsSubtab === 'goals'}
		<div class="gw-layout">
			<div class="gw-main">
				<div class="gw-toolbar">
					<!-- kit §2.3 — category filter chips -->
					<div class="gw-cat-chips">
						<button
							type="button"
							class="gw-cat-chip"
							class:gw-cat-chip--active={filterCat === 'all'}
							onclick={() => (filterCat = 'all')}>All</button
						>
						{#each groupedGoals as grp (grp.id)}
							<button
								type="button"
								class="gw-cat-chip"
								class:gw-cat-chip--active={filterCat === grp.id}
								onclick={() => (filterCat = filterCat === grp.id ? 'all' : grp.id)}
								style="--gw-cat-dot:{grp.color}"
							>
								<span class="gw-cat-chip-dot"></span>{grp.name}
							</button>
						{/each}
					</div>
					<div class="goal-sort-bar">
						<span class="goal-sort-label">Sort</span>
						<Switch
							options={[
								{ id: 'category', label: 'By status' },
								{ id: 'deadline', label: 'By deadline' }
							]}
							value={goalSortMode}
							onchange={(id) => (goalSortMode = id as typeof goalSortMode)}
						/>
					</div>
				</div>
				{#if goalSortMode === 'category'}
					{#each statusSections as section (section.id)}
						<SectionLabel>{section.label}</SectionLabel>
						<div class="goal-groups goal-groups--status-grid">
							{#each section.items as { goal, group } (goal.id)}
								{@const progress = calculateGoalProgress(goal)}
								{@const deadline = deadlineState(goal.deadline)}
								{@const overdueSubtasks = flattenRows(goal.subtasks as SubtaskRecord[]).filter(
									(r) =>
										subtaskIsActive(r.task) &&
										r.task.deadline &&
										deadlineState(r.task.deadline).tone === 'overdue'
								).length}
								<div
									class="goal-card{highlightGoalId === goal.id ? ' goal-card--highlight' : ''}"
									data-goal-id={goal.id}
									style="--goal-cat-color:{group.color}"
								>
									<div
										class="goal-card-top"
										role="button"
										tabindex="0"
										aria-expanded={isExpanded(goal.id)}
										onclick={() => toggleExpand(goal.id)}
										onkeydown={(e) => e.key === 'Enter' && toggleExpand(goal.id)}
									>
										<div class="goal-card-hero-row">
											<div class="goal-card-hero-copy">
												<SectionLabel>{group.name}</SectionLabel>
												<div class="goal-title-wrap">
													<span class="goal-chevron" aria-hidden="true"
														>{isExpanded(goal.id) ? '▾' : '▸'}</span
													>
													<h3 class="goal-title goal-title--card">{goal.name}</h3>
												</div>
												{#if goal.desc?.trim()}
													<div class="goal-card-why">&ldquo;{goal.desc.trim()}&rdquo;</div>
												{/if}
											</div>
											<div
												class="goal-card-progress-cluster"
												onclick={(e) => e.stopPropagation()}
												role="presentation"
											>
												<Donut
													value={progress.percent}
													max={100}
													size={62}
													thickness={6}
													color={deadline.daysRemaining !== null && deadline.daysRemaining < 0
														? 'var(--a400)'
														: 'var(--g400)'}
												>
													{#snippet children()}
														<span style="font-size:var(--text-base);font-family:var(--sf)"
															>{progress.percent}<span
																style="font-size:var(--text-2xs);color:var(--tx3)">%</span
															></span
														>
													{/snippet}
												</Donut>
												{#if progress.total > 0 || progress.wontDo > 0}
													<span class="goal-progress-summary"
														>{progress.completed}/{progress.total} · {progress.percent}%{#if progress.wontDo}
															· {progress.wontDo} won't do{/if}</span
													>
												{/if}
											</div>
										</div>
										<div class="goal-card-head goal-card-head--sub">
											<div class="goal-card-head-left">
												{#if goal.peopleTagged.length}
													<div class="goal-inline-people">
														{#each visibleGoalPeople(goal.peopleTagged, 3) as personId (personId)}
															<button
																type="button"
																class="badge goal-person-tag goal-person-tag--link"
																onclick={(e) => {
																	e.stopPropagation();
																	goto(`/social?subtab=people&person=${personId}`);
																}}
																title="View person"
															>
																<span
																	class="goal-person-tag__avatar"
																	style={`--goal-pchip-bg:${personColor(personId)}`}
																	>{personInitials(personId)}</span
																>
																{personFirstName(personId)}
															</button>
														{/each}
														{#if goal.peopleTagged.length > 3}
															<span class="badge goal-person-tag goal-person-tag--overflow"
																>+{goal.peopleTagged.length - 3}</span
															>
														{/if}
													</div>
												{/if}
												<div class="goal-inline-meta">
													{#if goal.deadline && deadline.daysRemaining !== null && deadline.daysRemaining < 0}
														<Chip tone="red">{Math.abs(deadline.daysRemaining)}d overdue</Chip>
													{:else if goal.deadline && deadline.label && deadline.tone !== 'neutral'}
														<Chip
															tone={deadline.tone === 'overdue'
																? 'amber'
																: deadline.tone === 'today'
																	? 'amber'
																	: deadline.tone === 'soon'
																		? 'green'
																		: 'neutral'}>{deadline.label}</Chip
														>
													{/if}
													{#if overdueSubtasks > 0}
														<span class="badge goal-deadline-badge goal-deadline-badge--overdue"
															>{overdueSubtasks} subtask{overdueSubtasks > 1 ? 's' : ''} overdue</span
														>
													{/if}
													{#if goal.deadline}
														<span class="goal-due-text">Due {fmtDeadline(goal.deadline)}</span>
													{/if}
												</div>
											</div>
											<div class="goal-actions">
												<IconButton
													title="Edit goal"
													onclick={(e) => {
														e.stopPropagation();
														openEdit(goal.id);
													}}>⚙</IconButton
												>
												<IconButton
													title="Delete goal"
													onclick={(e) => {
														e.stopPropagation();
														deleteGoal(goal.id);
													}}>✕</IconButton
												>
											</div>
										</div>
									</div>

									{#if isExpanded(goal.id) || progress.total === 0}
									<div class="goal-card-bottom">
										{#if progress.total === 0}
											<div class="goal-inline-meta">
												{#if isGoalWontDo(goal)}
													<span class="goal-wont-do-chip">Won't do</span>
													<button
														type="button"
														class="btns goal-restore-btn"
														onclick={() => restoreParentGoal(goal.id)}>Restore</button
													>
												{:else}
													<label class="goal-complete-check">
														<input
															type="checkbox"
															checked={goal.done}
															onchange={() => toggleGoal(goal.id)}
														/>
														<span>Mark done</span>
													</label>
													<button
														type="button"
														class="btns goal-wont-do-btn"
														onclick={() => markGoalWontDo(goal.id)}>Won't do</button
													>
												{/if}
											</div>
										{/if}

										{#if isExpanded(goal.id)}
											<div class="goal-task-list gl-milestone-area">
												{#each flattenRows(goal.subtasks as SubtaskRecord[]) as row (row.task.id)}
													{@const rowDeadline = row.task.deadline
														? deadlineState(row.task.deadline)
														: null}
													<div class="goal-task-row" class:goal-task-row--wont-do={subtaskIsWontDo(row.task)} style={`padding-left:${row.depth * 20}px`}>
														<input
															type="checkbox"
															checked={row.task.status === 'done'}
															disabled={subtaskIsWontDo(row.task)}
															onchange={() => toggleGoal(goal.id, row.task.id)}
														/>
														<div
															class="goal-task-copy"
															role="button"
															tabindex="0"
															onclick={() => openEditSubtask(goal.id, row.task.id)}
															onkeydown={(e) =>
																e.key === 'Enter' && openEditSubtask(goal.id, row.task.id)}
															style="cursor:pointer"
														>
															<div
																class="goal-task-title"
																style={row.task.status === 'done'
																	? 'text-decoration:line-through;opacity:0.4'
																	: subtaskIsWontDo(row.task)
																		? 'opacity:0.45;font-style:italic'
																		: ''}
															>
																{row.task.name}
															</div>
															{#if row.task.notes}
																<p class="goal-task-notes">{row.task.notes}</p>
															{/if}
														</div>
														<div class="goal-task-right">
															{#each (row.task.personIds ?? []).slice(0, 2) as pid (pid)}
																<button
																	type="button"
																	class="badge goal-person-tag goal-person-tag--link"
																	title={personLabel(pid)}
																	onclick={(e) => {
																		e.stopPropagation();
																		goto(`/social?subtab=people&person=${pid}`);
																	}}
																>
																	<span
																		class="goal-person-tag__avatar"
																		style={`--goal-pchip-bg:${personColor(pid)}`}
																		>{personInitials(pid)}</span
																	>
																	{personFirstName(pid)}
																</button>
															{/each}
															{#if (row.task.personIds?.length ?? 0) > 2}
																<span class="badge goal-person-tag goal-person-tag--overflow"
																	>+{(row.task.personIds?.length ?? 0) - 2}</span
																>
															{/if}
															{#if rowDeadline && subtaskIsActive(row.task)}
																<span
																	class={`goal-subtask-status goal-subtask-status--${rowDeadline.tone === 'overdue' ? 'overdue' : rowDeadline.tone}`}
																	>{rowDeadline.tone === 'overdue'
																		? `${Math.abs(rowDeadline.daysRemaining ?? 0)}d over`
																		: rowDeadline.label}</span
																>
															{/if}
															{#if row.task.status === 'done'}
																{#if row.task.deadline}<span class="goal-due-text"
																		>Due {new Date(
																			row.task.deadline + 'T12:00:00'
																		).toLocaleDateString('en-US', {
																			month: 'short',
																			day: 'numeric'
																		})}</span
																	>{/if}
																<button
																	type="button"
																	class="goal-due-text goal-done-date-btn"
																	onclick={(e: MouseEvent) => {
																		e.stopPropagation();
																		openEditSubtask(goal.id, row.task.id);
																	}}
																	title="Click to change completion date"
																	>✓ {(row.task as any).completedAt
																		? fmtCompletedAt((row.task as any).completedAt)
																		: 'done'}</button
																>
																{#if (row.task as any).done && detectSocialType(row.task.name || '') && (Array.isArray((row.task as any).personIds) ? (row.task as any).personIds : (goal.peopleTagged ?? [])).length > 0}<button
																		type="button"
																		class="btns ui-btn-compact goal-subtask-log-btn"
																		onclick={(e: MouseEvent) => {
																			e.stopPropagation();
																			const pids = Array.isArray((row.task as any).personIds)
																				? (row.task as any).personIds
																				: (goal.peopleTagged ?? []);
																			autoLogFromCompletion(
																				row.task.name || '',
																				pids,
																				(row.task as any).completedAt
																			);
																			const dk = (row.task as any).completedAt
																				? new Date((row.task as any).completedAt)
																						.toISOString()
																						.slice(0, 10)
																				: new Date().toISOString().slice(0, 10);
																			goto(
																				`/social?subtab=log${dk !== new Date().toISOString().slice(0, 10) ? '&date=' + dk : ''}`,
																				{ noScroll: false }
																			);
																		}}
																		title="Log this interaction in People">Log →</button
																	>{/if}
															{/if}
															{#if subtaskIsWontDo(row.task)}
																<span class="goal-wont-do-chip">Won't do</span>
																<button
																	type="button"
																	class="btns goal-restore-btn"
																	onclick={() => restoreSubtaskRow(goal.id, row.task.id)}
																	>Restore</button
																>
															{/if}
														</div>
														<div class="goal-task-actions">
															{#if subtaskIsActive(row.task)}
																{@render subtaskWontDoAction(goal.id, row.task.id)}
															{/if}
															<button
																type="button"
																class="ibtn"
																title="Delete task"
																onclick={() => deleteSubtask(goal.id, row.task.id)}>✕</button
															>
														</div>
													</div>
												{/each}
												<div class="goal-add-task">
													<button
														type="button"
														class="btns"
														onclick={() => openAddSubtask(goal.id, null)}>+ New task</button
													>
												</div>
											</div>
										{/if}
									</div>
									{/if}
								</div>
							{/each}
						</div>
					{/each}
					{#if wontDoGoalsWithGroup.length}
						<SectionLabel>WON'T DO · RECOVERABLE</SectionLabel>
						<div class="goal-groups goal-groups--wont-do">
							{#each wontDoGoalsWithGroup as { goal, group } (goal.id)}
								<div
									class="goal-card goal-card--wont-do{highlightGoalId === goal.id
										? ' goal-card--highlight'
										: ''}"
									data-goal-id={goal.id}
									style="--goal-cat-color:{group.color}"
								>
									<div class="goal-card-top">
										<div class="goal-card-head">
											<h3 class="goal-title goal-title--card">{goal.name}</h3>
											<span class="goal-wont-do-chip">Won't do</span>
											<button
												type="button"
												class="btns goal-restore-btn"
												onclick={() => restoreParentGoal(goal.id)}>Restore</button
											>
										</div>
									</div>
								</div>
							{/each}
						</div>
					{/if}
					{#if allCompletedGoals.length}
						<div class="goal-completed-section goal-completed-section--global">
							<button
								type="button"
								class="goal-completed-title goal-completed-toggle"
								onclick={() => (completedSectionOpen = !completedSectionOpen)}
								aria-expanded={completedSectionOpen}
							>
								<span class="goal-chevron" aria-hidden="true"
									>{completedSectionOpen ? '▾' : '▸'}</span
								>
								Completed ({allCompletedGoals.length})
							</button>
							{#if completedSectionOpen}
								{#each allCompletedGoals as { goal, group } (goal.id)}
									{@const progress = calculateGoalProgress(goal)}
									{@const deadline = deadlineState(goal.deadline)}
									<div
										class="goal-card goal-card--completed{highlightGoalId === goal.id
											? ' goal-card--highlight'
											: ''}"
										data-goal-id={goal.id}
										style="--goal-cat-color:{group.color}"
									>
										<div class="goal-card-top">
											<div class="goal-card-head">
												{#if progress.total > 0}
													<div
														class="goal-title-wrap"
														role="button"
														tabindex="0"
														aria-expanded={isExpanded(goal.id)}
														onclick={() => toggleExpand(goal.id)}
														onkeydown={(e: KeyboardEvent) => {
															if (e.key === 'Enter') toggleExpand(goal.id);
														}}
													>
														<span class="goal-chevron" aria-hidden="true"
															>{isExpanded(goal.id) ? '▾' : '▸'}</span
														>
														<h2 class="goal-title" style:font-family="var(--sf)">
															<s>{goal.name}</s>
														</h2>
													</div>
												{:else}
													<div class="goal-title-wrap">
														<h2 class="goal-title" style:font-family="var(--sf)">
															<s>{goal.name}</s>
														</h2>
													</div>
												{/if}
												{#if goal.peopleTagged.length}
													<div class="goal-inline-people">
														{#each visibleGoalPeople(goal.peopleTagged, 3) as personId (personId)}
															<button
																type="button"
																class="badge goal-person-tag goal-person-tag--link"
																onclick={(e) => {
																	e.stopPropagation();
																	goto(`/social?subtab=people&person=${personId}`);
																}}
																title="View person"
															>
																<span
																	class="goal-person-tag__avatar"
																	style={`--goal-pchip-bg:${personColor(personId)}`}
																	>{personInitials(personId)}</span
																>
																{personFirstName(personId)}
															</button>
														{/each}
														{#if goal.peopleTagged.length > 3}
															<span class="badge goal-person-tag goal-person-tag--overflow"
																>+{goal.peopleTagged.length - 3}</span
															>
														{/if}
													</div>
												{/if}
												<div class="goal-inline-meta">
													{#if goal.completedAt}
														<button
															type="button"
															class="badge goal-deadline-badge goal-deadline-badge--neutral"
															style="cursor:pointer"
															onclick={(e: MouseEvent) => {
																e.stopPropagation();
																openEdit(goal.id, true);
															}}
															title="Click to change completion date"
															>Completed {fmtCompletedAt(goal.completedAt)}</button
														>
													{:else}
														<button
															type="button"
															class="badge goal-deadline-badge goal-deadline-badge--neutral"
															style="cursor:pointer"
															onclick={(e: MouseEvent) => {
																e.stopPropagation();
																openEdit(goal.id, true);
															}}
															title="Click to set completion date">Completed</button
														>
													{/if}
													{#if goal.deadline}
														<span class="goal-due-text">Due {fmtDeadline(goal.deadline)}</span>
													{/if}
												</div>
												<div class="goal-actions">
													{#if progress.total === 0}
														<button
															type="button"
															class="ibtn"
															title="Mark as not done"
															onclick={(e) => {
																e.stopPropagation();
																toggleGoal(goal.id);
															}}>↩</button
														>
													{/if}
													<IconButton
														title="Edit goal"
														onclick={(e) => {
															e.stopPropagation();
															openEdit(goal.id);
														}}>⚙</IconButton
													>
													<IconButton
														title="Delete goal"
														onclick={(e) => {
															e.stopPropagation();
															deleteGoal(goal.id);
														}}>✕</IconButton
													>
												</div>
											</div>
										</div>
										<div class="goal-card-bottom">
											<div class="goal-inline-meta">
												<span class="badge goal-no-tasks"
													>{progress.completed}/{progress.total} · {progress.percent}%</span
												>
											</div>
											{#if isExpanded(goal.id)}
												<div class="goal-task-list gl-milestone-area">
													{#each flattenRows(goal.subtasks as SubtaskRecord[]) as row (row.task.id)}
														{@const rowDeadline = row.task.deadline
															? deadlineState(row.task.deadline)
															: null}
														<div class="goal-task-row" class:goal-task-row--wont-do={subtaskIsWontDo(row.task)} style={`padding-left:${row.depth * 20}px`}>
															<input
																type="checkbox"
																checked={row.task.status === 'done'}
																disabled={subtaskIsWontDo(row.task)}
																onchange={() => toggleGoal(goal.id, row.task.id)}
															/>
															<div class="goal-task-copy">
																<div
																	class="goal-task-title"
																	style={row.task.status === 'done'
																		? 'text-decoration:line-through;opacity:0.4'
																		: subtaskIsWontDo(row.task)
																			? 'opacity:0.45;font-style:italic'
																			: ''}
																>
																	{row.task.name}
																</div>
																{#if row.task.notes}
																	<p class="goal-task-notes">{row.task.notes}</p>
																{/if}
															</div>
															<div class="goal-task-right">
																{#each (row.task.personIds ?? []).slice(0, 2) as pid (pid)}
																	<button
																		type="button"
																		class="badge goal-person-tag goal-person-tag--link"
																		title={personLabel(pid)}
																		onclick={(e) => {
																			e.stopPropagation();
																			goto(`/social?subtab=people&person=${pid}`);
																		}}
																	>
																		<span
																			class="goal-person-tag__avatar"
																			style={`--goal-pchip-bg:${personColor(pid)}`}
																			>{personInitials(pid)}</span
																		>
																		{personFirstName(pid)}
																	</button>
																{/each}
																{#if (row.task.personIds?.length ?? 0) > 2}
																	<span class="badge goal-person-tag goal-person-tag--overflow"
																		>+{(row.task.personIds?.length ?? 0) - 2}</span
																	>
																{/if}
																{#if rowDeadline && subtaskIsActive(row.task)}
																	<span
																		class={`goal-subtask-status goal-subtask-status--${rowDeadline.tone === 'overdue' ? 'overdue' : rowDeadline.tone}`}
																		>{rowDeadline.tone === 'overdue'
																			? `${Math.abs(rowDeadline.daysRemaining ?? 0)}d over`
																			: rowDeadline.label}</span
																	>
																{/if}
																{#if row.task.status === 'done'}
																	{#if row.task.deadline}<span class="goal-due-text"
																			>Due {new Date(
																				row.task.deadline + 'T12:00:00'
																			).toLocaleDateString('en-US', {
																				month: 'short',
																				day: 'numeric'
																			})}</span
																		>{/if}
																	<button
																		type="button"
																		class="goal-due-text goal-done-date-btn"
																		onclick={(e: MouseEvent) => {
																			e.stopPropagation();
																			openEditSubtask(goal.id, row.task.id);
																		}}
																		title="Click to change completion date"
																		>✓ {(row.task as any).completedAt
																			? fmtCompletedAt((row.task as any).completedAt)
																			: 'done'}</button
																	>
																	{#if detectSocialType(row.task.name || '') && (Array.isArray((row.task as any).personIds) ? (row.task as any).personIds : (goal.peopleTagged ?? [])).length > 0}<button
																			type="button"
																			class="btns ui-btn-compact goal-subtask-log-btn"
																			onclick={(e: MouseEvent) => {
																				e.stopPropagation();
																				const pids = Array.isArray((row.task as any).personIds)
																					? (row.task as any).personIds
																					: (goal.peopleTagged ?? []);
																				autoLogFromCompletion(
																					row.task.name || '',
																					pids,
																					(row.task as any).completedAt
																				);
																				const dk = (row.task as any).completedAt
																					? new Date((row.task as any).completedAt)
																							.toISOString()
																							.slice(0, 10)
																					: new Date().toISOString().slice(0, 10);
																				goto(
																					`/social?subtab=log${dk !== new Date().toISOString().slice(0, 10) ? '&date=' + dk : ''}`,
																					{ noScroll: false }
																				);
																			}}
																			title="Log this interaction in People">Log →</button
																		>{/if}
																{:else if row.task.deadline}
																	<span class="goal-due-text"
																		>Due {new Date(
																			row.task.deadline + 'T12:00:00'
																		).toLocaleDateString('en-US', {
																			month: 'short',
																			day: 'numeric'
																		})}</span
																	>
																{/if}
																{#if subtaskIsWontDo(row.task)}
																	<span class="goal-wont-do-chip">Won't do</span>
																	<button
																		type="button"
																		class="btns goal-restore-btn"
																		onclick={() => restoreSubtaskRow(goal.id, row.task.id)}
																		>Restore</button
																	>
																{/if}
															</div>
															<div class="goal-task-actions">
																{#if subtaskIsActive(row.task)}
																	{@render subtaskWontDoAction(goal.id, row.task.id)}
																{/if}
																<button
																	type="button"
																	class="ibtn"
																	title="Delete task"
																	onclick={() => deleteSubtask(goal.id, row.task.id)}>✕</button
																>
															</div>
														</div>
													{/each}
												</div>
											{/if}
										</div>
									</div>
								{/each}
							{/if}
						</div>
					{/if}
				{:else}
					<div class="goal-groups goal-groups--flat">
						{#each sortedGoalsList as { goal, group } (goal.id)}
							{@const progress = calculateGoalProgress(goal)}
							{@const deadline = deadlineState(goal.deadline)}
							{@const overdueSubtasks = flattenRows(goal.subtasks as SubtaskRecord[]).filter(
								(r) =>
									subtaskIsActive(r.task) &&
									r.task.deadline &&
									deadlineState(r.task.deadline).tone === 'overdue'
							).length}
							<div
								class="goal-card{highlightGoalId === goal.id ? ' goal-card--highlight' : ''}"
								data-goal-id={goal.id}
								style="--goal-cat-color:{group.color}"
							>
								<div
									class="goal-card-top"
									role="button"
									tabindex="0"
									aria-expanded={isExpanded(goal.id)}
									onclick={() => toggleExpand(goal.id)}
									onkeydown={(e) => e.key === 'Enter' && toggleExpand(goal.id)}
								>
									<div class="goal-card-hero-row">
										<div class="goal-card-hero-copy">
											<SectionLabel>{group.name}</SectionLabel>
											<div class="goal-title-wrap">
												<span class="goal-chevron" aria-hidden="true"
													>{isExpanded(goal.id) ? '▾' : '▸'}</span
												>
												<h3 class="goal-title goal-title--card">{goal.name}</h3>
											</div>
											{#if goal.desc?.trim()}
												<div class="goal-card-why">&ldquo;{goal.desc.trim()}&rdquo;</div>
											{/if}
										</div>
										<div
											class="goal-card-progress-cluster"
											onclick={(e) => e.stopPropagation()}
											role="presentation"
										>
											<Donut
												value={progress.percent}
												max={100}
												size={62}
												thickness={6}
												color={deadline.daysRemaining !== null && deadline.daysRemaining < 0
													? 'var(--a400)'
													: 'var(--g400)'}
											>
												{#snippet children()}
													<span style="font-size:var(--text-base);font-family:var(--sf)"
														>{progress.percent}<span
															style="font-size:var(--text-2xs);color:var(--tx3)">%</span
														></span
													>
												{/snippet}
											</Donut>
											{#if progress.total > 0 || progress.wontDo > 0}
												<span class="goal-progress-summary"
													>{progress.completed}/{progress.total} · {progress.percent}%{#if progress.wontDo}
														· {progress.wontDo} won't do{/if}</span
												>
											{/if}
										</div>
									</div>
									<div class="goal-card-head goal-card-head--sub">
										<div class="goal-card-head-left">
											{#if goal.peopleTagged.length}
												<div class="goal-inline-people">
													{#each visibleGoalPeople(goal.peopleTagged, 3) as personId (personId)}
														<button
															type="button"
															class="badge goal-person-tag goal-person-tag--link"
															onclick={(e) => {
																e.stopPropagation();
																goto(`/social?subtab=people&person=${personId}`);
															}}
															title="View person"
														>
															<span
																class="goal-person-tag__avatar"
																style={`--goal-pchip-bg:${personColor(personId)}`}
																>{personInitials(personId)}</span
															>
															{personFirstName(personId)}
														</button>
													{/each}
													{#if goal.peopleTagged.length > 3}
														<span class="badge goal-person-tag goal-person-tag--overflow"
															>+{goal.peopleTagged.length - 3}</span
														>
													{/if}
												</div>
											{/if}
											<div class="goal-inline-meta">
												{#if deadline && deadline.tone !== 'neutral'}
													<Chip
														tone={deadline.tone === 'overdue'
															? 'amber'
															: deadline.tone === 'today'
																? 'amber'
																: deadline.tone === 'soon'
																	? 'green'
																	: 'neutral'}>{deadline.label}</Chip
													>
												{/if}
												{#if overdueSubtasks > 0}
													<span class="badge goal-deadline-badge goal-deadline-badge--overdue"
														>{overdueSubtasks} subtask{overdueSubtasks > 1 ? 's' : ''} overdue</span
													>
												{/if}
												{#if goal.deadline}
													<span class="goal-due-text">Due {fmtDeadline(goal.deadline)}</span>
												{/if}
											</div>
										</div>
										<div class="goal-actions">
											<IconButton
												title="Edit goal"
												onclick={(e) => {
													e.stopPropagation();
													openEdit(goal.id);
												}}>⚙</IconButton
											>
											<IconButton
												title="Delete goal"
												onclick={(e) => {
													e.stopPropagation();
													deleteGoal(goal.id);
												}}>✕</IconButton
											>
										</div>
									</div>
								</div>
								{#if isExpanded(goal.id) || progress.total === 0}
								<div class="goal-card-bottom">
									{#if progress.total === 0}
										<div class="goal-inline-meta">
											{#if isGoalWontDo(goal)}
												<span class="goal-wont-do-chip">Won't do</span>
												<button
													type="button"
													class="btns goal-restore-btn"
													onclick={() => restoreParentGoal(goal.id)}>Restore</button
												>
											{:else}
												<label class="goal-complete-check">
													<input
														type="checkbox"
														checked={goal.done}
														onchange={() => toggleGoal(goal.id)}
													/>
													<span>Mark done</span>
												</label>
												<button
													type="button"
													class="btns goal-wont-do-btn"
													onclick={() => markGoalWontDo(goal.id)}>Won't do</button
												>
											{/if}
										</div>
									{/if}
									{#if isExpanded(goal.id)}
										<div class="goal-task-list gl-milestone-area">
											{#each flattenRows(goal.subtasks as SubtaskRecord[]) as row (row.task.id)}
												{@const rowDeadline = row.task.deadline
													? deadlineState(row.task.deadline)
													: null}
												<div class="goal-task-row" class:goal-task-row--wont-do={subtaskIsWontDo(row.task)} style={`padding-left:${row.depth * 20}px`}>
													<input
														type="checkbox"
														checked={row.task.status === 'done'}
														disabled={subtaskIsWontDo(row.task)}
														onchange={() => toggleGoal(goal.id, row.task.id)}
													/>
													<div class="goal-task-copy">
														<div
															class="goal-task-title"
															style={row.task.status === 'done'
																? 'text-decoration:line-through;opacity:0.4'
																: subtaskIsWontDo(row.task)
																	? 'opacity:0.45;font-style:italic'
																	: ''}
														>
															{row.task.name}
														</div>
														{#if row.task.notes}<p class="goal-task-notes">{row.task.notes}</p>{/if}
													</div>
													<div class="goal-task-right">
														{#each (row.task.personIds ?? []).slice(0, 2) as pid (pid)}
															<button
																type="button"
																class="badge goal-person-tag goal-person-tag--link"
																title={personLabel(pid)}
																onclick={(e) => {
																	e.stopPropagation();
																	goto(`/social?subtab=people&person=${pid}`);
																}}
															>
																<span
																	class="goal-person-tag__avatar"
																	style={`--goal-pchip-bg:${personColor(pid)}`}
																	>{personInitials(pid)}</span
																>
																{personFirstName(pid)}
															</button>
														{/each}
														{#if (row.task.personIds?.length ?? 0) > 2}
															<span class="badge goal-person-tag goal-person-tag--overflow"
																>+{(row.task.personIds?.length ?? 0) - 2}</span
															>
														{/if}
														{#if rowDeadline && subtaskIsActive(row.task)}
															<span
																class={`goal-subtask-status goal-subtask-status--${rowDeadline.tone === 'overdue' ? 'overdue' : rowDeadline.tone}`}
																>{rowDeadline.tone === 'overdue'
																	? `${Math.abs(rowDeadline.daysRemaining ?? 0)}d over`
																	: rowDeadline.label}</span
															>
														{/if}
														{#if subtaskIsWontDo(row.task)}
															<span class="goal-wont-do-chip">Won't do</span>
															<button
																type="button"
																class="btns goal-restore-btn"
																onclick={() => restoreSubtaskRow(goal.id, row.task.id)}
																>Restore</button
															>
														{/if}
													</div>
													<div class="goal-task-actions">
														{#if subtaskIsActive(row.task)}
															{@render subtaskWontDoAction(goal.id, row.task.id)}
														{/if}
														<button
															type="button"
															class="ibtn"
															title="Delete task"
															onclick={() => deleteSubtask(goal.id, row.task.id)}>✕</button
														>
													</div>
												</div>
											{/each}
										</div>
										<button
											type="button"
											class="btns goal-add-task-btn ui-block"
											onclick={() => openAddSubtask(goal.id)}>+ Add task</button
										>
									{/if}
								</div>
								{/if}
							</div>
						{/each}
					</div>
					{#if wontDoGoalsWithGroup.length}
						<SectionLabel>WON'T DO · RECOVERABLE</SectionLabel>
						<div class="goal-groups goal-groups--wont-do">
							{#each wontDoGoalsWithGroup as { goal, group } (goal.id)}
								<div
									class="goal-card goal-card--wont-do{highlightGoalId === goal.id
										? ' goal-card--highlight'
										: ''}"
									data-goal-id={goal.id}
									style="--goal-cat-color:{group.color}"
								>
									<div class="goal-card-top">
										<div class="goal-card-head">
											<h3 class="goal-title goal-title--card">{goal.name}</h3>
											<span class="goal-wont-do-chip">Won't do</span>
											<button
												type="button"
												class="btns goal-restore-btn"
												onclick={() => restoreParentGoal(goal.id)}>Restore</button
											>
										</div>
									</div>
								</div>
							{/each}
						</div>
					{/if}
					{#if allCompletedGoals.length}
						<div class="goal-completed-section goal-completed-section--global">
							<button
								type="button"
								class="goal-completed-title goal-completed-toggle"
								onclick={() => (completedSectionOpen = !completedSectionOpen)}
								aria-expanded={completedSectionOpen}
							>
								<span class="goal-chevron" aria-hidden="true"
									>{completedSectionOpen ? '▾' : '▸'}</span
								>
								Completed ({allCompletedGoals.length})
							</button>
							{#if completedSectionOpen}
								{#each allCompletedGoals as { goal, group } (goal.id)}
									{@const progress = calculateGoalProgress(goal)}
									{@const deadline = deadlineState(goal.deadline)}
									<div
										class="goal-card goal-card--completed{highlightGoalId === goal.id
											? ' goal-card--highlight'
											: ''}"
										data-goal-id={goal.id}
										style="--goal-cat-color:{group.color}"
									>
										<div class="goal-card-top">
											<div class="goal-card-head">
												{#if progress.total > 0}
													<div
														class="goal-title-wrap"
														role="button"
														tabindex="0"
														aria-expanded={isExpanded(goal.id)}
														onclick={() => toggleExpand(goal.id)}
														onkeydown={(e: KeyboardEvent) => {
															if (e.key === 'Enter') toggleExpand(goal.id);
														}}
													>
														<span class="goal-chevron" aria-hidden="true"
															>{isExpanded(goal.id) ? '▾' : '▸'}</span
														>
														<h2 class="goal-title" style:font-family="var(--sf)">
															<s>{goal.name}</s>
														</h2>
													</div>
												{:else}
													<div class="goal-title-wrap">
														<h2 class="goal-title" style:font-family="var(--sf)">
															<s>{goal.name}</s>
														</h2>
													</div>
												{/if}
												{#if goal.peopleTagged.length}
													<div class="goal-inline-people">
														{#each visibleGoalPeople(goal.peopleTagged, 3) as personId (personId)}
															<button
																type="button"
																class="badge goal-person-tag goal-person-tag--link"
																onclick={(e) => {
																	e.stopPropagation();
																	goto(`/social?subtab=people&person=${personId}`);
																}}
																title="View person"
															>
																<span
																	class="goal-person-tag__avatar"
																	style={`--goal-pchip-bg:${personColor(personId)}`}
																	>{personInitials(personId)}</span
																>
																{personFirstName(personId)}
															</button>
														{/each}
														{#if goal.peopleTagged.length > 3}
															<span class="badge goal-person-tag goal-person-tag--overflow"
																>+{goal.peopleTagged.length - 3}</span
															>
														{/if}
													</div>
												{/if}
												<div class="goal-inline-meta">
													{#if goal.completedAt}
														<button
															type="button"
															class="badge goal-deadline-badge goal-deadline-badge--neutral"
															style="cursor:pointer"
															onclick={(e: MouseEvent) => {
																e.stopPropagation();
																openEdit(goal.id, true);
															}}
															title="Click to change completion date"
															>Completed {fmtCompletedAt(goal.completedAt)}</button
														>
													{:else}
														<button
															type="button"
															class="badge goal-deadline-badge goal-deadline-badge--neutral"
															style="cursor:pointer"
															onclick={(e: MouseEvent) => {
																e.stopPropagation();
																openEdit(goal.id, true);
															}}
															title="Click to set completion date">Completed</button
														>
													{/if}
													{#if goal.deadline}
														<span class="goal-due-text">Due {fmtDeadline(goal.deadline)}</span>
													{/if}
												</div>
												<div class="goal-actions">
													{#if progress.total === 0}
														<button
															type="button"
															class="ibtn"
															title="Mark as not done"
															onclick={(e) => {
																e.stopPropagation();
																toggleGoal(goal.id);
															}}>↩</button
														>
													{/if}
													<IconButton
														title="Edit goal"
														onclick={(e) => {
															e.stopPropagation();
															openEdit(goal.id);
														}}>⚙</IconButton
													>
													<IconButton
														title="Delete goal"
														onclick={(e) => {
															e.stopPropagation();
															deleteGoal(goal.id);
														}}>✕</IconButton
													>
												</div>
											</div>
										</div>
										<div class="goal-card-bottom">
											<div class="goal-inline-meta">
												<span class="badge goal-no-tasks"
													>{progress.completed}/{progress.total} · {progress.percent}%</span
												>
											</div>
											{#if isExpanded(goal.id)}
												<div class="goal-task-list gl-milestone-area">
													{#each flattenRows(goal.subtasks as SubtaskRecord[]) as row (row.task.id)}
														{@const rowDeadline = row.task.deadline
															? deadlineState(row.task.deadline)
															: null}
														<div class="goal-task-row" class:goal-task-row--wont-do={subtaskIsWontDo(row.task)} style={`padding-left:${row.depth * 20}px`}>
															<input
																type="checkbox"
																checked={row.task.status === 'done'}
																disabled={subtaskIsWontDo(row.task)}
																onchange={() => toggleGoal(goal.id, row.task.id)}
															/>
															<div class="goal-task-copy">
																<div
																	class="goal-task-title"
																	style={row.task.status === 'done'
																		? 'text-decoration:line-through;opacity:0.4'
																		: subtaskIsWontDo(row.task)
																			? 'opacity:0.45;font-style:italic'
																			: ''}
																>
																	{row.task.name}
																</div>
																{#if row.task.notes}<p class="goal-task-notes">
																		{row.task.notes}
																	</p>{/if}
															</div>
															<div class="goal-task-right">
																{#each (row.task.personIds ?? []).slice(0, 2) as pid (pid)}
																	<button
																		type="button"
																		class="badge goal-person-tag goal-person-tag--link"
																		title={personLabel(pid)}
																		onclick={(e) => {
																			e.stopPropagation();
																			goto(`/social?subtab=people&person=${pid}`);
																		}}
																	>
																		<span
																			class="goal-person-tag__avatar"
																			style={`--goal-pchip-bg:${personColor(pid)}`}
																			>{personInitials(pid)}</span
																		>
																		{personFirstName(pid)}
																	</button>
																{/each}
																{#if (row.task.personIds?.length ?? 0) > 2}
																	<span class="badge goal-person-tag goal-person-tag--overflow"
																		>+{(row.task.personIds?.length ?? 0) - 2}</span
																	>
																{/if}
																{#if row.task.status === 'done'}
																	{#if row.task.deadline}<span class="goal-due-text"
																			>Due {new Date(
																				row.task.deadline + 'T12:00:00'
																			).toLocaleDateString('en-US', {
																				month: 'short',
																				day: 'numeric'
																			})}</span
																		>{/if}
																	<button
																		type="button"
																		class="goal-due-text goal-done-date-btn"
																		onclick={(e: MouseEvent) => {
																			e.stopPropagation();
																			openEditSubtask(goal.id, row.task.id);
																		}}
																		title="Click to change completion date"
																		>✓ {(row.task as any).completedAt
																			? fmtCompletedAt((row.task as any).completedAt)
																			: 'done'}</button
																	>
																{:else if row.task.deadline}
																	<span class="goal-due-text"
																		>Due {new Date(
																			row.task.deadline + 'T12:00:00'
																		).toLocaleDateString('en-US', {
																			month: 'short',
																			day: 'numeric'
																		})}</span
																	>
																{/if}
																{#if subtaskIsWontDo(row.task)}
																	<span class="goal-wont-do-chip">Won't do</span>
																	<button
																		type="button"
																		class="btns goal-restore-btn"
																		onclick={() => restoreSubtaskRow(goal.id, row.task.id)}
																		>Restore</button
																	>
																{/if}
															</div>
															<div class="goal-task-actions">
																{#if subtaskIsActive(row.task)}
																	{@render subtaskWontDoAction(goal.id, row.task.id)}
																{/if}
																<button
																	type="button"
																	class="ibtn"
																	title="Delete task"
																	onclick={() => deleteSubtask(goal.id, row.task.id)}>✕</button
																>
															</div>
														</div>
													{/each}
												</div>
											{/if}
										</div>
									</div>
								{/each}
							{/if}
						</div>
					{/if}
				{/if}
			</div>
			<aside class="gw-rail" aria-label="Goal insights">
				<Card padding={16}>
					{#snippet children()}
						<SectionLabel>THIS WEEK</SectionLabel>
						<div class="gw-rail-list">
							{#each dueThisWeekGoals as row (row.goal.id)}
								<div class="gw-rail-row">
									<span
										class="gw-rail-dot"
										class:gw-rail-dot--urgent={row.dr !== null && row.dr <= 1}
									></span>
									<span class="gw-rail-row-name">{row.goal.name}</span>
									<span class="gw-rail-row-meta">{row.dr === 0 ? 'today' : `${row.dr}d`}</span>
								</div>
							{:else}
								<p class="gw-rail-empty">Nothing due this week.</p>
							{/each}
						</div>
					{/snippet}
				</Card>
				<Card padding={16}>
					{#snippet children()}
						<SectionLabel>QUICK STATS</SectionLabel>
						<div class="goals-stat-strip goals-stat-strip--rail" aria-label="Goal overview stats">
							<div class="goals-stat-card">
								<div class="goals-stat-val">{openGoalsCount}</div>
								<div class="goals-stat-label">Active</div>
							</div>
							<div class="goals-stat-card">
								<div class="goals-stat-val">{keptGoalsCount}</div>
								<div class="goals-stat-label">Kept</div>
							</div>
							<div class="goals-stat-card">
								<div
									class="goals-stat-val"
									style:color={overdueGoalsCount > 0 ? 'var(--r400)' : 'var(--tx3)'}
								>
									{overdueGoalsCount}
								</div>
								<div class="goals-stat-label">Overdue</div>
							</div>
							<div class="goals-stat-card goals-stat-card--progress">
								<div class="goals-stat-val" style:color="var(--g400)">
									{avgGoalProgress}<span class="goals-stat-suffix">%</span>
								</div>
								<div class="goals-stat-label">Avg progress</div>
							</div>
						</div>
					{/snippet}
				</Card>
				{#if birthdayAutoGoal}
					<Card padding={16} class="gw-rail-card--soft">
						{#snippet children()}
							<SectionLabel>BIRTHDAY AUTOMATION</SectionLabel>
							<p class="gw-rail-note">
								&ldquo;{birthdayAutoGoal.name}&rdquo; was auto-created from a birthday — gift goals
								appear 3 weeks ahead.
							</p>
						{/snippet}
					</Card>
				{/if}
			</aside>
		</div>
	{/if}
</div>

{#if deletedGoalUndo}
	<div class="goal-undo-toast">
		<span>Goal deleted</span>
		<button type="button" class="goal-undo-btn" onclick={undoDeleteGoal}>Undo</button>
	</div>
{/if}
{#if deletedSubtaskUndo}
	<div class="goal-undo-toast">
		<span>Subtask deleted</span>
		<button type="button" class="goal-undo-btn" onclick={undoDeleteSubtask}>Undo</button>
	</div>
{/if}

{#if propagatePrompt}
	<div class="goal-propagate-toast">
		<span
			>Apply person tags to all {propagatePrompt.subtaskCount} subtask{propagatePrompt.subtaskCount >
			1
				? 's'
				: ''}?</span
		>
		<button type="button" class="goal-propagate-yes" onclick={applyPropagation}>Yes</button>
		<button type="button" class="goal-propagate-no" onclick={() => (propagatePrompt = null)}
			>No</button
		>
	</div>
{/if}

<Modal
	open={subtaskModalOpen}
	title={subtaskEditor?.subtaskId ? 'Edit task' : 'New task'}
	subtitle={subtaskModalGoal?.name}
	onclose={cancelSubtaskEdit}
>
	{#snippet children()}
		{#if subtaskEditor}
			<div class="field">
				<label for="st-title">Task</label>
				<input
					id="st-title"
					class="inp"
					bind:value={subtaskEditor.name}
					placeholder="What is the task?"
				/>
			</div>

			<div class="field">
				<label for="st-notes">Description</label>
				<textarea
					id="st-notes"
					class="inp"
					rows="2"
					bind:value={subtaskEditor.notes}
					placeholder="Optional details"
				></textarea>
			</div>

			<div class="field">
				<label for="st-deadline">Deadline</label>
				<input id="st-deadline" class="inp" type="date" bind:value={subtaskEditor.deadline} />
				{#if subtaskEditor.deadline && deadlineState(subtaskEditor.deadline).tone === 'overdue'}
					<p class="goal-deadline-warn">⚠ This deadline is in the past.</p>
				{/if}
			</div>

			{#if subtaskEditor.subtaskId}
				{@const _editGoal = goalRecords.find((g) => g.id === subtaskEditor!.goalId)}
				{@const _editSubtask = _editGoal
					? getSubtaskById(_editGoal, subtaskEditor!.subtaskId!)
					: null}
				{#if _editSubtask?.status === 'done'}
					<div class="field">
						<label for="st-completed-at">Completed on</label>
						<input
							id="st-completed-at"
							class="inp"
							type="date"
							bind:value={subtaskEditor.completedAt}
							max={localDay()}
						/>
					</div>
				{/if}
			{/if}

			<div class="field">
				<div class="field-label">People</div>
				<div class="goal-people-picker">
					{#if subtaskEditor.personIds.length > 0}
						<div class="goal-people-tagged">
							{#each subtaskEditor.personIds as pid (pid)}
								<button
									type="button"
									class="pchip pchip--sm"
									onclick={() => {
										if (subtaskEditor) {
											subtaskEditor.personIds = subtaskEditor.personIds.filter((id) => id !== pid);
											subtaskEditor = { ...subtaskEditor };
										}
									}}
								>
									<span class="pchip-av pchip-av--dyn" style={`--pchip-bg:${personColor(pid)}`}
										>{personInitials(pid)}</span
									>
									{personFirstName(pid)} ✕
								</button>
							{/each}
						</div>
					{/if}
					<input
						class="inp"
						type="search"
						placeholder="Search people to tag…"
						bind:value={subtaskEditor.peopleQuery}
						autocomplete="off"
					/>
					{#if subtaskEditor.peopleQuery.trim()}
						<div class="mood-people-chips mood-people-chips--filtered">
							{#each allPeopleSorted.filter((p) => !subtaskEditor?.personIds.includes(p.id) && (p.name || '')
										.toLowerCase()
										.includes(subtaskEditor!.peopleQuery.trim().toLowerCase())) as p (p.id)}
								<button
									type="button"
									class="pchip pchip--sm"
									onclick={() => {
										if (subtaskEditor && !subtaskEditor.personIds.includes(p.id)) {
											subtaskEditor.personIds = [...subtaskEditor.personIds, p.id];
										}
										subtaskEditor!.peopleQuery = '';
									}}
								>
									<span class="pchip-av pchip-av--dyn" style={`--pchip-bg:${personColor(p.id)}`}
										>{personInitials(p.id)}</span
									>
									{personFirstName(p.id)}
								</button>
							{/each}
						</div>
					{/if}
				</div>
			</div>
		{/if}
	{/snippet}
	{#snippet footer()}
		<Button kind="secondary" onclick={cancelSubtaskEdit}>Cancel</Button>
		<Button kind="primary" onclick={saveSubtask} disabled={!subtaskEditor?.name.trim()}
			>Save task</Button
		>
	{/snippet}
</Modal>

<style>
	.goals-page {
		display: grid;
		gap: var(--space-4);
	}

	.gw-layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 280px;
		gap: var(--space-3);
		align-items: start;
	}
	.gw-main {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		min-width: 0;
	}
	.gw-toolbar {
		display: flex;
		flex-direction: column;
		gap: var(--space-1-5);
	}
	.gw-rail {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		position: sticky;
		top: var(--space-4);
	}
	.gw-rail-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-1-5);
		margin-top: var(--space-2);
	}
	.gw-rail-row {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		font-size: var(--text-sm);
		min-width: 0;
	}
	.gw-rail-dot {
		width: 6px;
		height: 6px;
		border-radius: var(--radius-pill);
		flex-shrink: 0;
		background: var(--a400);
	}
	.gw-rail-dot--urgent {
		background: var(--r400);
	}
	.gw-rail-row-name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--tx);
	}
	.gw-rail-row-meta {
		font-size: var(--text-2xs);
		color: var(--tx3);
		font-variant-numeric: tabular-nums;
		flex-shrink: 0;
	}
	.gw-rail-empty,
	.gw-rail-note {
		margin: var(--space-2) 0 0;
		font-size: var(--text-2xs);
		color: var(--tx2);
		line-height: 1.5;
	}
	.gw-rail-note {
		font-style: italic;
	}
	:global(.gw-rail-card--soft) {
		background: var(--bg-soft);
	}
	.goal-groups--status-grid {
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-2-5);
		margin-bottom: var(--space-2);
	}
	.goals-stat-strip--rail {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-2-5);
		margin-top: var(--space-2);
	}
	@media (max-width: 960px) {
		.gw-layout {
			grid-template-columns: 1fr;
		}
		.gw-rail {
			position: static;
		}
		.goal-groups--status-grid {
			grid-template-columns: 1fr;
		}
	}

	.field-warning {
		margin: var(--space-1) 0 0;
		font-size: var(--text-xs);
		color: var(--color-orange, #c97631);
	}

	/* ─── Calendar (uses shared soc-cal-* grid; goals-cal-* = item pills only) ─── */
	.goals-cal-wrap {
		margin-top: 0;
		padding-top: 10px;
	}
	.goals-cal-view-toggle {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		margin-bottom: var(--space-3);
		justify-content: flex-end;
	}
	/* Cells match soc-cal-cell anatomy: date top-right, items stacked below */
	.goals-cal-grid .soc-cal-cell--pad,
	.goals-cal-cell--pad {
		min-height: 76px;
	}
	.goals-cal-cell {
		flex-direction: column;
		justify-content: flex-start; /* override soc-cal-cell's flex-end */
		align-items: stretch; /* override soc-cal-cell's flex-start */
		gap: var(--space-1);
		padding: var(--space-2) var(--space-2-5) var(--space-1-5);
		background: rgba(255, 255, 255, 0.56);
		min-height: 76px;
		overflow: hidden;
		cursor: default;
	}
	.goals-cal-cell--has-items {
		background: var(--bg3);
	}
	.goals-cal-cell--empty-click {
		background: rgba(255, 255, 255, 0.56);
		cursor: pointer;
	}
	.goals-cal-cell--empty-click:hover {
		background: rgba(255, 255, 255, 0.78);
	}
	/* Year view cell states — match Social/Mood mini calendar aesthetics */
	.soc-cal-year-grid .soc-cal-cell--in {
		background: rgba(255, 255, 255, 0.56);
	}
	.soc-cal-year-grid .soc-cal-cell-n {
		color: var(--tx2);
		font-weight: 500;
	}
	.goals-cal-year-cell--has {
		background: var(--b100);
		border-color: var(--b200);
	}
	.goals-cal-year-cell--has .soc-cal-cell-n {
		color: var(--b700);
	}
	.goals-cal-year-cell--done {
		background: var(--g100);
		border-color: var(--g200);
	}
	.goals-cal-year-cell--done .soc-cal-cell-n {
		color: var(--g700);
	}
	@media (prefers-color-scheme: dark) {
		.goals-cal-cell,
		.goals-cal-cell--empty-click {
			background: rgba(255, 255, 255, 0.055) !important;
		}
		.goals-cal-cell--empty-click:hover {
			background: rgba(255, 255, 255, 0.09) !important;
		}
		.goals-cal-cell--has-items {
			background: var(--bg3) !important;
		}
		/* Year view: dark mode overrides must come after light mode base */
		.soc-cal-year-grid .soc-cal-cell--in {
			background: rgba(255, 255, 255, 0.055) !important;
		}
		.soc-cal-year-grid .soc-cal-cell-n {
			color: var(--tx) !important;
		}
		.goals-cal-year-cell--has {
			background: var(--b50) !important;
			border-color: var(--b200) !important;
		}
		.goals-cal-year-cell--has .soc-cal-cell-n {
			color: var(--b500) !important;
		}
		.goals-cal-year-cell--done {
			background: var(--g50, rgba(58, 100, 20, 0.18)) !important;
			border-color: var(--g200) !important;
		}
		.goals-cal-year-cell--done .soc-cal-cell-n {
			color: var(--g500) !important;
		}
	}
	/* data-theme="dark" override */
	:global(html[data-theme='dark']) .goals-cal-cell,
	.goals-cal-cell--empty-click {
		background: rgba(255, 255, 255, 0.055) !important;
	}
	:global(html[data-theme='dark']) .goals-cal-cell--empty-click:hover {
		background: rgba(255, 255, 255, 0.09) !important;
	}
	:global(html[data-theme='dark']) .goals-cal-cell--has-items {
		background: var(--bg3) !important;
	}
	/* Year view: dark mode overrides must come after light mode base */
	:global(html[data-theme='dark']) .soc-cal-year-grid .soc-cal-cell--in {
		background: rgba(255, 255, 255, 0.055) !important;
	}
	:global(html[data-theme='dark']) .soc-cal-year-grid .soc-cal-cell-n {
		color: var(--tx) !important;
	}
	:global(html[data-theme='dark']) .goals-cal-year-cell--has {
		background: var(--b50) !important;
		border-color: var(--b200) !important;
	}
	:global(html[data-theme='dark']) .goals-cal-year-cell--has .soc-cal-cell-n {
		color: var(--b500) !important;
	}
	:global(html[data-theme='dark']) .goals-cal-year-cell--done {
		background: var(--g50, rgba(58, 100, 20, 0.18)) !important;
		border-color: var(--g200) !important;
	}
	:global(html[data-theme='dark']) .goals-cal-year-cell--done .soc-cal-cell-n {
		color: var(--g500) !important;
	}

	/* Date number floated to top-right, matching Mood/People calendar anatomy */
	.goals-cal-cell-top {
		display: flex;
		justify-content: flex-end;
	}
	/* Item pills inside cells */
	.goals-cal-item {
		display: block;
		width: 100%;
		min-width: 0;
		text-align: left;
		font-size: var(--text-xs);
		line-height: 1.3;
		padding: 2px var(--space-1);
		border-radius: 3px;
		border: none;
		cursor: pointer;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		transition: opacity 0.1s;
	}
	.goals-cal-item--goal {
		background: color-mix(in srgb, var(--goal-cal-color, var(--b500)) 12%, transparent);
		color: var(--goal-cal-color, var(--b600));
		font-weight: 600;
	}
	.goals-cal-item--subtask {
		background: color-mix(in srgb, var(--goal-cal-color, var(--b500)) 6%, var(--bg2));
		color: var(--tx2);
		cursor: default;
	}
	.goals-cal-item--overdue.goals-cal-item--goal {
		background: var(--r50);
		color: var(--r600);
	}
	.goals-cal-item--overdue.goals-cal-item--subtask {
		background: color-mix(in srgb, var(--r50) 50%, var(--bg2));
		color: var(--r600);
	}
	.goals-cal-item--done {
		opacity: 0.4;
		text-decoration: line-through;
	}
	.goals-cal-empty {
		font-size: var(--text-sm);
		color: var(--tx3);
		text-align: center;
		padding: var(--space-4);
	}
	.goals-cal-year-dot {
		display: block;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--b500, #1a6bbf);
		margin: 2px auto 0;
		box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.5);
	}
	.goals-cal-year-cell--done .goals-cal-year-dot {
		background: var(--g500, #3a6414);
		box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.5);
	}
	.goal-card-head--sub {
		align-items: flex-start;
		margin-top: var(--space-2);
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.goal-card-head-left {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		flex: 1;
		min-width: 0;
	}
	.goal-card-hero-row {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: var(--space-3);
	}
	.goal-card-hero-copy {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-1-5);
	}
	.goal-card-progress-cluster {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-1);
		flex-shrink: 0;
	}
	.goal-progress-summary {
		font-size: var(--text-2xs);
		font-weight: 600;
		color: var(--tx2);
		letter-spacing: -0.01em;
		white-space: nowrap;
		line-height: 1.2;
	}
	.goal-card-donut {
		flex-shrink: 0;
	}
	.goal-title--card {
		font-family: var(--sf);
		font-size: 21px;
		font-weight: 500;
		letter-spacing: -0.015em;
		margin: 0;
		line-height: 1.2;
		color: var(--tx);
	}
	.goal-card-why {
		font-family: var(--sf);
		font-style: italic;
		font-size: var(--text-sm-md);
		color: var(--tx2);
		line-height: 1.35;
	}
	.goals-stat-strip {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: var(--space-3);
		margin-bottom: var(--space-5);
	}
	.goals-stat-card {
		background: var(--bg-soft);
		border: 0.5px solid var(--bd);
		border-radius: var(--surface-radius);
		padding: var(--space-4);
	}
	.goals-stat-val {
		font-family: var(--sf);
		font-size: 32px;
		font-weight: 400;
		letter-spacing: -0.02em;
		line-height: 1;
		color: var(--tx);
	}
	.goals-stat-suffix {
		font-size: var(--text-lg);
	}
	.goals-stat-label {
		font-size: var(--text-xs);
		font-weight: 700;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--tx3);
		margin-top: 6px;
	}
	.goals-stat-bar-bg {
		height: 4px;
		background: var(--bg2);
		border-radius: 2px;
		margin-top: 10px;
		overflow: hidden;
	}
	.goals-stat-bar-fill {
		height: 100%;
		background: var(--g400);
		border-radius: 2px;
	}
	@media (max-width: 900px) {
		.goals-stat-strip {
			grid-template-columns: repeat(2, 1fr);
		}
	}
	.goal-complete-check {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		cursor: pointer;
		font-size: var(--text-sm);
		color: var(--tx2);
	}
	.goal-complete-check input[type='checkbox'] {
		cursor: pointer;
	}
	.page-head,
	.goal-editor-head,
	.goal-card-head,
	.goal-title-wrap,
	.goal-actions,
	.form-actions {
		display: flex;
		gap: var(--space-3);
	}
	.page-head,
	.goal-editor-head,
	.goal-card-head {
		justify-content: space-between;
		align-items: center;
	}
	.goal-editor {
		padding: var(--space-4);
	}
	.goal-card {
		background: color-mix(in srgb, var(--bg3) 70%, transparent);
		border: 0.5px solid var(--bd);
		border-radius: var(--radius-md);
		padding: var(--space-2) var(--space-3);
		margin-bottom: var(--space-1-5);
		cursor: pointer;
		transition: background 0.15s;
	}
	.goal-card:last-child {
		border-bottom: none;
	}
	.goal-card:hover {
		background: color-mix(in srgb, var(--g400) 4%, transparent);
		box-shadow: none;
	}
	.goal-card--highlight {
		animation: goalHighlightPulse 1.8s ease-out;
	}
	@keyframes goalHighlightPulse {
		0% {
			box-shadow: 0 0 0 3px color-mix(in srgb, var(--goal-cat-color, var(--g400)) 45%, transparent);
		}
		100% {
			box-shadow: none;
		}
	}
	.goal-card-top {
		padding: var(--space-3-5) var(--space-4) var(--space-1-5);
		cursor: pointer;
		user-select: none;
	}
	.goal-card-top:focus-visible {
		outline: 2px solid var(--g400);
		outline-offset: -2px;
		border-radius: var(--surface-radius);
	}
	.goal-card-bottom {
		padding: 0 var(--space-4) var(--space-3-5);
	}
	.goal-editor-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-3);
	}
	.goal-groups,
	.goal-group-list {
		display: grid;
		gap: var(--space-3-5);
	}
	.goal-sort-bar {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex-wrap: wrap;
	}
	.goal-sort-bar :global(.switch-opt) {
		font-size: var(--text-sm);
		padding: var(--space-1-5) var(--space-3);
	}
	.goal-sort-label {
		font-size: var(--text-sm);
		color: var(--tx3);
		font-weight: 600;
		letter-spacing: 0.04em;
	}
	.goal-sort-rbtn {
		font-size: var(--text-sm);
		padding: var(--space-1) var(--space-2-5);
		border-radius: var(--radius-2xl);
		border: 1.5px solid var(--bd);
		background: transparent;
		color: var(--tx2);
		cursor: pointer;
		transition:
			background 0.12s,
			border-color 0.12s,
			color 0.12s;
	}
	.goal-sort-rbtn.on {
		background: var(--accent, #6c47ff);
		border-color: var(--accent, #6c47ff);
		color: #fff;
	}
	.goal-group-title {
		font-size: 0.9rem;
		font-weight: 700;
		color: var(--tx2, #667085);
		letter-spacing: 0.08em;
		display: flex;
		align-items: center;
		gap: var(--space-2);
		text-transform: uppercase;
	}
	.goal-group-dot {
		width: 9px;
		height: 9px;
		border-radius: var(--radius-pill);
		display: inline-block;
	}
	.goal-progress-bar {
		height: 4px;
		background: var(--bg2, #eef2f7);
		border-radius: var(--chrome-radius, 12px) var(--chrome-radius, 12px) 0 0;
		overflow: hidden;
		margin: 0;
	}
	.goal-progress-fill {
		height: 100%;
		background: linear-gradient(90deg, var(--g400, #7bba4c), var(--g400));
	}
	.goal-title {
		margin: 0;
		font-size: var(--text-sm-md);
		font-weight: 500;
		letter-spacing: -0.01em;
		color: var(--tx);
	}
	.goal-title-wrap {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex: 1;
		min-width: 0;
	}
	.goal-chevron {
		color: var(--tx3, #8e8b84);
		font-size: 1rem;
		width: 18px;
		flex: 0 0 18px;
		text-align: center;
		user-select: none;
	}
	.goal-no-tasks {
		width: fit-content;
		background: var(--bg2, #eef2f7);
		color: var(--tx3, #8e8b84);
		font-size: var(--text-sm);
		padding: var(--space-1) var(--space-2-5);
	}
	.goal-inline-meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1-5);
	}
	.goal-inline-people {
		display: flex;
		align-items: center;
		gap: var(--space-1);
	}
	.goal-deadline-badge {
		font-size: var(--text-sm);
		padding: 3px var(--space-2);
		font-family: var(--ss);
	}
	button.goal-deadline-badge {
		appearance: none;
		background: none;
		border: none;
		cursor: pointer;
	}
	button.goal-deadline-badge:hover {
		text-decoration: underline;
	}
	.goal-deadline-badge--ok {
		background: color-mix(in srgb, var(--g500, #5a8a3c) 15%, transparent);
		color: var(--g700, #3d6a24);
	}
	.goal-deadline-badge--neutral {
		background: color-mix(in srgb, var(--g500, #5a8a3c) 15%, transparent);
		color: var(--g700, #3d6a24);
		border: 1px solid color-mix(in srgb, var(--g500, #5a8a3c) 40%, transparent);
	}
	.goal-deadline-badge--soon {
		background: color-mix(in srgb, var(--a500, #b87f00) 15%, transparent);
		color: var(--a700, #8a5f00);
	}
	.goal-deadline-badge--today {
		background: color-mix(in srgb, var(--a500, #b87f00) 15%, transparent);
		color: var(--a700, #8a5f00);
	}
	.goal-deadline-badge--warn {
		background: color-mix(in srgb, var(--a500, #b87f00) 15%, transparent);
		color: var(--a700, #8a5f00);
	}
	.goal-deadline-badge--danger {
		background: color-mix(in srgb, var(--r400, #c24e4e) 15%, transparent);
		color: var(--r500, #a63c3c);
	}
	.goal-deadline-badge--overdue {
		background: var(--r50, #fdecec);
		color: var(--r600, #b42318);
	}
	@media (prefers-color-scheme: dark) {
		.goal-deadline-badge--soon,
		.goal-deadline-badge--today,
		.goal-deadline-badge--warn {
			background: color-mix(in srgb, var(--a400, #fbbf24) 22%, transparent);
			color: var(--a400, #fbbf24);
		}
		.goal-deadline-badge--danger {
			background: color-mix(in srgb, var(--r400, #f87171) 20%, transparent);
			color: var(--r400, #f87171);
		}
		.goal-deadline-badge--overdue {
			background: var(--r50, #2d1515);
			color: var(--r600, #fca5a5);
		}
	}
	/* data-theme="dark" override */
	:global(html[data-theme='dark']) .goal-deadline-badge--soon,
	.goal-deadline-badge--today,
	.goal-deadline-badge--warn {
		background: color-mix(in srgb, var(--a400, #fbbf24) 22%, transparent);
		color: var(--a400, #fbbf24);
	}
	:global(html[data-theme='dark']) .goal-deadline-badge--danger {
		background: color-mix(in srgb, var(--r400, #f87171) 20%, transparent);
		color: var(--r400, #f87171);
	}
	:global(html[data-theme='dark']) .goal-deadline-badge--overdue {
		background: var(--r50, #2d1515);
		color: var(--r600, #fca5a5);
	}

	.goal-due-text {
		font-size: var(--text-sm);
		color: var(--tx3, #8e8b84);
		margin-left: auto;
		font-family: var(--ss);
	}
	button.goal-due-text {
		appearance: none;
		background: none;
		border: none;
		padding: 0;
		cursor: pointer;
	}
	button.goal-due-text:hover {
		text-decoration: underline;
		color: var(--tx2);
	}
	.goal-done-date-btn {
		color: var(--g700, #3d6a24) !important;
	}

	.goal-subtask-log-btn {
		font-size: var(--text-2xs);
		padding: 2px 7px;
		margin-left: var(--space-1);
		opacity: 0.75;
	}
	.goal-subtask-log-btn:hover {
		opacity: 1;
	}

	.goal-actions .ibtn {
		width: 20px;
		height: 20px;
		font-size: var(--text-sm-md);
		padding: 0;
		border: none;
		background: transparent;
		color: var(--tx3, #8e8b84);
	}
	.goal-cat-row {
		display: flex;
		gap: 5px;
	}
	.goal-cat-row select {
		flex: 1;
	}
	.goal-newcat-inline {
		margin-top: var(--space-2, 8px);
	}
	.goal-newcat-row {
		display: flex;
		gap: 5px;
		align-items: center;
	}
	.goal-newcat-row input {
		flex: 1;
	}
	.goal-newcat-swatches {
		display: flex;
		gap: 3px;
	}
	.color-swatch {
		width: 18px;
		height: 18px;
		border-radius: 50%;
		border: 2px solid transparent;
		cursor: pointer;
		padding: 0;
	}
	.color-swatch.sel {
		border-color: var(--tx, #333);
	}
	.goal-title-row,
	.goal-meta-row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
	}
	.goal-meta-row,
	.goal-desc,
	.goal-task-meta {
		color: var(--tx2, #667085);
	}
	.goal-desc {
		margin: var(--space-2) 0 0;
		white-space: pre-wrap;
	}
	/* znh4: subtask description should look secondary to the subtask
	   name — smaller, italicised, and a softer text color so it reads as
	   "context for this subtask" instead of competing with the title. */
	.goal-task-notes {
		margin: var(--space-1) 0 0;
		white-space: pre-wrap;
		font-size: var(--text-xs);
		font-style: italic;
		color: var(--tx3);
		line-height: 1.4;
	}
	.goal-deadline--overdue {
		background: var(--r50, #fdecec);
		color: var(--r600, #b42318);
	}
	.goal-deadline--today,
	.goal-deadline--soon {
		background: var(--a50, #fff5da);
		color: var(--a600, #b86e00);
	}
	.goal-deadline--neutral {
		background: var(--bg2, #eef2f7);
	}
	.goal-people-tags {
		display: flex;
		gap: var(--space-2);
		flex-wrap: wrap;
		margin-top: var(--space-2-5);
	}
	.goal-person-tag {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		padding: 2px 7px 2px 3px;
		border-radius: var(--radius-2xl);
		border: 0.5px solid var(--bd2);
		background: transparent;
		color: var(--tx2);
		font-size: var(--text-2xs);
		font-family: var(--ss);
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.goal-person-tag__avatar {
		width: 16px;
		height: 16px;
		border-radius: 50%;
		background: var(--goal-pchip-bg, var(--b400));
		color: #fff;
		font-size: 8px;
		font-weight: 500;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: 0 0 auto;
	}
	.goal-person-tag--overflow {
		color: var(--tx3, #8e8b84);
	}
	button.goal-person-tag--link {
		cursor: pointer;
		border: 0.5px solid var(--bd2);
		transition:
			background 0.12s,
			box-shadow 0.12s;
	}
	button.goal-person-tag--link:hover {
		background: var(--bg2);
	}
	.goal-meta-people {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 5px;
		margin-left: auto;
		min-width: 0;
	}
	.goal-task-list {
		display: grid;
		gap: var(--space-2-5);
		margin-top: var(--space-3-5);
	}
	.goal-task-row {
		display: grid;
		grid-template-columns: auto 1fr auto auto;
		gap: var(--space-2);
		align-items: center;
		padding-top: var(--space-2-5);
		border-top: 1px solid var(--bd2, #d9dee7);
	}
	.goal-task-row--wont-do {
		opacity: 0.88;
	}
	.goal-wont-do-chip {
		font-size: var(--text-2xs);
		color: var(--tx3);
		font-style: italic;
		white-space: nowrap;
	}
	.goal-wont-do-btn {
		font-size: var(--text-2xs);
		line-height: 1.3;
		white-space: nowrap;
		color: var(--tx3);
		background: transparent;
		border: 0.5px solid var(--bd2);
	}
	.goal-wont-do-icon {
		flex-shrink: 0;
		color: var(--tx2);
	}
	.goal-wont-do-icon:hover {
		color: var(--tx);
	}
	.goal-wont-do-icon__glyph {
		font-size: var(--text-sm);
		line-height: 1;
	}
	.goal-restore-btn {
		font-size: var(--text-2xs);
		line-height: 1.2;
		padding: var(--space-0-5) var(--space-1-5);
		white-space: nowrap;
		color: var(--tx2);
		background: transparent;
		border: none;
	}
	.goal-restore-btn:hover {
		color: var(--tx);
		text-decoration: underline;
		text-underline-offset: 2px;
	}
	.goal-card--wont-do {
		opacity: 0.85;
		border-style: dashed;
	}
	.goal-groups--wont-do {
		display: grid;
		gap: var(--space-3);
		margin-bottom: var(--space-4);
	}
	.goal-task-list .goal-task-row:first-child {
		border-top: none;
		padding-top: 0;
	}
	.goal-task-copy {
		min-width: 0;
	}
	.goal-task-right {
		display: flex;
		align-items: center;
		gap: 5px;
		flex-wrap: wrap;
		justify-content: flex-end;
	}
	.goal-task-title {
		font-weight: 400;
	}
	.goal-task-meta {
		display: flex;
		gap: var(--space-2);
		font-size: 0.8rem;
		text-transform: capitalize;
	}
	.goal-task-actions {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		flex-shrink: 0;
	}
	.goal-completed-section {
		border-top: 1px dashed var(--bd2, #d9dee7);
		margin-top: var(--space-2);
		padding-top: var(--space-2-5);
		display: grid;
		gap: var(--space-2);
	}
	.goal-completed-title {
		font-size: var(--text-2xs);
		font-weight: 700;
		color: var(--tx3, #8e8b84);
		text-transform: uppercase;
		letter-spacing: 0.08em;
	}
	.goal-completed-toggle {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		background: none;
		border: none;
		cursor: pointer;
		padding: 0;
		text-align: left;
		width: fit-content;
	}
	.goal-completed-toggle:hover {
		color: var(--tx2);
	}
	.goal-card--completed {
		opacity: 0.85;
	}
	.goal-card--completed .goal-card-top {
		padding: var(--space-1-5) var(--space-3) var(--space-1);
	}
	.goal-card--completed .goal-card-bottom {
		padding: 0 var(--space-3) var(--space-1-5);
	}
	.goal-card--completed .goal-title {
		font-size: var(--text-sm);
	}
	.goal-cat-label {
		font-size: var(--text-2xs);
		font-weight: 600;
		color: var(--goal-cat-color, var(--tx3));
		opacity: 0.8;
		border-left: 2px solid var(--goal-cat-color, var(--bd));
		padding-left: var(--space-1);
	}
	.goal-completed-section--global {
		margin-top: var(--space-3);
	}
	.goal-task-date-input {
		font-size: var(--text-2xs);
		padding: 3px var(--space-1);
		border-radius: 6px;
		border: 0.5px solid var(--bd2, #d9dee7);
		background: var(--bg3, #f5f5f5);
		color: var(--tx);
		width: 110px;
	}
	.goal-subtask-status {
		font-size: var(--text-2xs);
		white-space: nowrap;
	}
	.goal-subtask-status--overdue {
		color: var(--r600, #b42318);
	}
	.goal-subtask-status--today {
		color: var(--a600, #b86e00);
	}
	.goal-subtask-status--soon {
		color: var(--a600, #b86e00);
	}
	.goal-subtask-status--neutral {
		color: var(--tx3, #8e8b84);
	}
	.goal-deadline-warn {
		font-size: var(--text-xs);
		color: var(--r600, #b42318);
		margin: var(--space-1) 0 0;
	}
	.goal-add-task {
		margin-top: var(--space-2-5);
	}
	.goal-add-task button {
		width: 100%;
	}
	.modal-bg {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.4);
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 1000;
	}
	.modal-box {
		background: var(--bg1, #fff);
		border-radius: var(--radius-lg);
		padding: var(--space-5);
		max-width: 400px;
		width: 90%;
		box-shadow: 0 4px 20px rgba(0, 0, 0, 0.15);
	}
	.modal-actions {
		display: flex;
		gap: var(--space-2);
		justify-content: flex-end;
		margin-top: var(--space-3, 12px);
	}
	@media (max-width: 720px) {
		.goal-editor-grid {
			grid-template-columns: 1fr;
		}
		.goal-card-head {
			flex-direction: column;
		}
		.goal-meta-people {
			margin-left: 0;
			width: 100%;
		}
	}
	.goal-undo-toast {
		position: fixed;
		bottom: 24px;
		left: 50%;
		transform: translateX(-50%);
		background: var(--bg2, #333);
		color: var(--tx, #fff);
		padding: var(--space-2-5) 18px;
		border-radius: var(--radius-md);
		display: flex;
		gap: var(--space-3);
		align-items: center;
		font-size: var(--text-sm-md);
		box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18);
		z-index: 9999;
		animation: goal-toast-in 0.2s ease;
	}
	@keyframes goal-toast-in {
		from {
			opacity: 0;
			transform: translateX(-50%) translateY(12px);
		}
		to {
			opacity: 1;
			transform: translateX(-50%) translateY(0);
		}
	}
	.goal-undo-btn {
		background: none;
		border: none;
		color: var(--a500, #7c3aed);
		font-weight: 600;
		font-size: var(--text-sm-md);
		cursor: pointer;
		padding: 2px var(--space-1-5);
		border-radius: 6px;
	}
	.goal-undo-btn:hover {
		background: var(--a50, rgba(124, 58, 237, 0.1));
	}
	.goal-propagate-toast {
		position: fixed;
		top: 72px;
		left: 50%;
		transform: translateX(-50%);
		background: var(--a600, #6d28d9);
		color: #fff;
		padding: var(--space-3) 20px;
		border-radius: var(--radius-md);
		display: flex;
		gap: var(--space-3);
		align-items: center;
		font-size: var(--text-sm-md);
		font-weight: 500;
		box-shadow: 0 6px 24px rgba(0, 0, 0, 0.28);
		z-index: 9999;
		min-width: 280px;
		animation: goal-toast-in 0.2s ease;
	}
	.goal-propagate-toast span {
		flex: 1;
	}
	.goal-propagate-yes {
		background: rgba(255, 255, 255, 0.2);
		border: 1px solid rgba(255, 255, 255, 0.35);
		color: #fff;
		font-weight: 600;
		font-size: var(--text-sm);
		cursor: pointer;
		padding: var(--space-1) var(--space-2-5);
		border-radius: var(--radius-sm);
	}
	.goal-propagate-yes:hover {
		background: rgba(255, 255, 255, 0.3);
	}
	.goal-propagate-no {
		background: none;
		border: none;
		color: rgba(255, 255, 255, 0.7);
		font-weight: 500;
		font-size: var(--text-sm);
		cursor: pointer;
		padding: var(--space-1) var(--space-2-5);
		border-radius: var(--radius-sm);
	}
	.goal-propagate-no:hover {
		color: #fff;
	}

	/* Phase 2 kit — Goals */
	.gw-cat-chips {
		display: flex;
		gap: var(--space-1-5);
		flex-wrap: wrap;
	}
	.gw-cat-chip {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		padding: var(--space-0-5) var(--space-2-5);
		min-height: 24px;
		border-radius: var(--radius-pill);
		font-size: var(--text-sm);
		font-weight: 600;
		border: 1px solid var(--bd);
		background: transparent;
		color: var(--tx2);
		cursor: pointer;
		transition: all 0.12s;
	}
	.gw-cat-chip--active {
		background: var(--g400);
		border-color: var(--g400);
		color: #fff;
	}
	.gw-cat-chip-dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--gw-cat-dot, var(--tx3));
		flex-shrink: 0;
	}
	.goal-groups {
		display: grid;
		grid-template-columns: 1fr;
		gap: var(--space-4);
	}
	/* ─── Phase 6: Goals header ─── */
	.gl-header {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		margin-bottom: var(--space-5);
		gap: var(--space-4);
	}
	.gl-header-left {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}
	.gl-header-right {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		flex-shrink: 0;
	}
	.gl-h1 {
		font-size: var(--text-display);
		font-weight: 400;
		letter-spacing: -0.025em;
		color: var(--tx);
		margin: 0;
		line-height: 1.1;
	}
	.gl-period {
		color: var(--g400);
	}
	.gl-sub {
		font-size: var(--text-sm);
		color: var(--tx2);
		font-style: italic;
		margin: 0;
	}
	@media (max-width: 640px) {
		.gl-header {
			flex-direction: column;
			align-items: flex-start;
		}
	}
	/* ─── Phase 6: Goal card ─── */
	.gl-progress-label {
		font-size: var(--text-2xs);
		color: var(--tx3);
		margin-top: var(--space-1-5);
		text-align: right;
	}
	.gl-milestone-area {
		border: 0.5px dashed var(--bd2, var(--bd));
		border-radius: var(--radius-md);
		padding: var(--space-2);
		margin-top: var(--space-3);
	}
</style>
