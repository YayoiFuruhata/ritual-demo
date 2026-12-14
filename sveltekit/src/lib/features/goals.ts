import type { Goal, Subtask } from '$lib/types/domain';

export interface GoalRecord extends Goal {
	title?: string;
	desc?: string;
	catId?: string;
	personIds?: string[];
	created?: string;
	completedAt?: number;
}

export interface SubtaskRecord extends Subtask {
	text?: string;
	done?: boolean;
	personIds?: string[];
	completedAt?: number; // ms timestamp, set when status → 'done'
}

export interface GoalDraft {
	id?: string;
	name: string;
	deadline: string;
	category: string;
	color: number;
	peopleTagged: string[];
	description?: string;
	completedAtDate?: string; // YYYY-MM-DD, only for editing done goals
}

export interface GoalProgress {
	total: number;
	completed: number;
	/** Subtasks marked won't do (excluded from completion denominator) */
	wontDo: number;
	percent: number;
}

export function subtaskIsWontDo(subtask: SubtaskRecord | Subtask): boolean {
	return subtask.status === 'wont_do';
}

export function subtaskIsActive(subtask: SubtaskRecord | Subtask): boolean {
	return subtask.status !== 'done' && subtask.status !== 'wont_do';
}

export interface DeadlineInfo {
	label: string;
	tone: 'neutral' | 'soon' | 'today' | 'overdue';
	daysRemaining: number | null;
}

function isDoneStatus(status: Subtask['status'] | undefined, done: boolean | undefined): boolean {
	if (status === 'done') return true;
	return !!done;
}

function uniqueIds(ids: string[] | undefined): string[] {
	return [...new Set((ids ?? []).filter(Boolean))];
}

function createId(prefix: string): string {
	return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function normalizeSubtaskRecord(raw: Partial<SubtaskRecord> | undefined): SubtaskRecord {
	const name = (raw?.name ?? raw?.text ?? (raw as any)?.title ?? '').trim();
	const subtasks = Array.isArray(raw?.subtasks)
		? raw.subtasks.map((subtask) => normalizeSubtaskRecord(subtask as Partial<SubtaskRecord>))
		: [];
	const status = isDoneStatus(raw?.status, raw?.done)
		? 'done'
		: raw?.status === 'wont_do'
			? 'wont_do'
			: raw?.status === 'blocked' || raw?.status === 'in-progress'
				? raw.status
				: 'not-started';

	return {
		...(raw as SubtaskRecord),
		id: raw?.id?.trim() || createId('st_'),
		name,
		text: name,
		status,
		done: status === 'done',
		subtasks,
		notes: raw?.notes ?? '',
		deadline: raw?.deadline ?? (raw as any)?.dueDate ?? '',
		personIds: uniqueIds(
			raw?.personIds ??
				(raw as any)?.taggedPeople ??
				(Array.isArray((raw as any)?.people) ? (raw as any).people : []) ??
				((raw as any)?.personId ? [(raw as any).personId] : [])
		)
	};
}

export function normalizeGoalRecord(raw: Partial<GoalRecord> | undefined): GoalRecord {
	const name = (raw?.name ?? raw?.title ?? '').trim();
	// Migrate legacy 'tasks' field to 'subtasks'
	const rawSubtasks = Array.isArray(raw?.subtasks)
		? raw.subtasks
		: Array.isArray((raw as any)?.tasks)
			? (raw as any).tasks
			: [];
	const subtasks = rawSubtasks.map((subtask: Partial<SubtaskRecord>) =>
		normalizeSubtaskRecord(subtask)
	);
	const peopleTagged = uniqueIds(raw?.peopleTagged ?? raw?.personIds);

	return {
		...(raw as GoalRecord),
		id: raw?.id?.trim() || createId('goal_'),
		name,
		title: name,
		deadline: raw?.deadline ?? (raw as any)?.targetDate ?? '',
		category: raw?.category ?? raw?.catId ?? '',
		catId: raw?.category ?? raw?.catId ?? '',
		color: typeof raw?.color === 'number' ? raw.color : 0,
		done: raw?.done ?? false,
		wontDo: raw?.wontDo === true,
		subtasks,
		peopleTagged,
		personIds: peopleTagged,
		desc: raw?.desc ?? ''
	};
}

function flattenSubtasks(subtasks: SubtaskRecord[]): SubtaskRecord[] {
	return subtasks.flatMap((subtask) => [
		subtask,
		...flattenSubtasks(subtask.subtasks as SubtaskRecord[])
	]);
}

export function calculateGoalProgress(goal: GoalRecord): GoalProgress {
	const flat = flattenSubtasks(goal.subtasks as SubtaskRecord[]);
	const wontDo = flat.filter((subtask) => subtaskIsWontDo(subtask)).length;
	const completed = flat.filter((subtask) => subtask.status === 'done').length;
	const total = flat.length - wontDo;
	return {
		total,
		completed,
		wontDo,
		percent: total ? Math.round((completed / total) * 100) : goal.done ? 100 : 0
	};
}

export function latestSubtaskCompletedMs(subtasks: SubtaskRecord[]): number {
	let latest = 0;
	for (const s of subtasks ?? []) {
		if (s.completedAt && s.completedAt > latest) latest = s.completedAt;
		const child = latestSubtaskCompletedMs(s.subtasks as SubtaskRecord[]);
		if (child > latest) latest = child;
	}
	return latest;
}

function updateSubtaskTree(
	subtasks: SubtaskRecord[],
	targetId: string
): [SubtaskRecord[], boolean] {
	let found = false;
	const nextSubtasks = subtasks.map((subtask) => {
		if (subtask.id === targetId) {
			found = true;
			return markSubtaskTree(subtask, subtask.status !== 'done');
		}
		const [children, childFound] = updateSubtaskTree(subtask.subtasks as SubtaskRecord[], targetId);
		if (!childFound) return subtask;
		found = true;
		return { ...subtask, subtasks: children };
	});
	return [nextSubtasks, found];
}

function markSubtaskTree(subtask: SubtaskRecord, complete: boolean): SubtaskRecord {
	const nextStatus: Subtask['status'] = complete ? 'done' : 'not-started';
	return {
		...subtask,
		status: nextStatus,
		done: complete,
		completedAt: complete ? (subtask.completedAt ?? Date.now()) : undefined,
		subtasks: (subtask.subtasks as SubtaskRecord[]).map((child) => markSubtaskTree(child, complete))
	};
}

function setSubtaskWontDoInTree(
	subtasks: SubtaskRecord[],
	targetId: string
): [SubtaskRecord[], boolean] {
	let found = false;
	const nextSubtasks = subtasks.map((subtask) => {
		if (subtask.id === targetId) {
			found = true;
			return {
				...subtask,
				status: 'wont_do' as const,
				done: false,
				completedAt: undefined
			};
		}
		const [children, childFound] = setSubtaskWontDoInTree(
			subtask.subtasks as SubtaskRecord[],
			targetId
		);
		if (!childFound) return subtask;
		found = true;
		return { ...subtask, subtasks: children };
	});
	return [nextSubtasks, found];
}

function restoreSubtaskInTree(
	subtasks: SubtaskRecord[],
	targetId: string
): [SubtaskRecord[], boolean] {
	let found = false;
	const nextSubtasks = subtasks.map((subtask) => {
		if (subtask.id === targetId) {
			found = true;
			return {
				...subtask,
				status: 'not-started' as const,
				done: false,
				completedAt: undefined
			};
		}
		const [children, childFound] = restoreSubtaskInTree(
			subtask.subtasks as SubtaskRecord[],
			targetId
		);
		if (!childFound) return subtask;
		found = true;
		return { ...subtask, subtasks: children };
	});
	return [nextSubtasks, found];
}

export function setSubtaskWontDo(goal: GoalRecord, targetId: string): GoalRecord {
	const [subtasks, found] = setSubtaskWontDoInTree(goal.subtasks as SubtaskRecord[], targetId);
	if (!found) return goal;
	const nextGoal = { ...goal, subtasks, done: false, completedAt: undefined };
	return nextGoal;
}

export function restoreSubtaskInGoal(goal: GoalRecord, targetId: string): GoalRecord {
	const [subtasks, found] = restoreSubtaskInTree(goal.subtasks as SubtaskRecord[], targetId);
	if (!found) return goal;
	return { ...goal, subtasks, wontDo: false };
}

export function setGoalWontDo(goal: GoalRecord): GoalRecord {
	return {
		...goal,
		wontDo: true,
		done: false,
		completedAt: undefined
	};
}

export function restoreGoal(goal: GoalRecord): GoalRecord {
	return {
		...goal,
		wontDo: false
	};
}

export function toggleGoalRecordCompletion(goal: GoalRecord, targetId?: string): GoalRecord {
	if (!targetId || targetId === goal.id) {
		const nextDone = !goal.done;
		// ex5z: when completing goal directly, use latestSubtaskCompletedMs if subtasks exist
		const inferredAt = nextDone
			? (latestSubtaskCompletedMs(goal.subtasks as SubtaskRecord[]) || Date.now())
			: undefined;
		return {
			...goal,
			done: nextDone,
			completedAt: inferredAt,
			subtasks: (goal.subtasks as SubtaskRecord[]).map((subtask) =>
				markSubtaskTree(subtask, nextDone)
			)
		};
	}

	const [subtasks, found] = updateSubtaskTree(goal.subtasks as SubtaskRecord[], targetId);
	if (!found) return goal;
	const nextGoal = { ...goal, subtasks };
	const progress = calculateGoalProgress(nextGoal);
	const allDone = progress.total > 0 ? progress.completed === progress.total : nextGoal.done;
	// ex5z: always update completedAt when all subtasks done, not just on first completion
	const inferredCompletedAt = latestSubtaskCompletedMs(subtasks as SubtaskRecord[]) || Date.now();
	return {
		...nextGoal,
		done: allDone,
		// 6u4m: preserve existing completedAt when goal is still done but not all subtasks complete
		completedAt: allDone
			? inferredCompletedAt
			: (nextGoal.done ? nextGoal.completedAt : undefined)
	};
}

export function saveGoalRecord(goals: GoalRecord[], draft: GoalDraft): GoalRecord[] {
	const normalizedDraft = {
		id: draft.id,
		name: draft.name.trim(),
		title: draft.name.trim(),
		deadline: draft.deadline,
		category: draft.category,
		catId: draft.category,
		color: draft.color,
		peopleTagged: uniqueIds(draft.peopleTagged),
		personIds: uniqueIds(draft.peopleTagged),
		desc: draft.description?.trim() ?? ''
	};

	if (draft.id) {
		return goals.map((goal) => {
			if (goal.id !== draft.id) return goal;
			const updated = normalizeGoalRecord({ ...goal, ...normalizedDraft });
			if (draft.completedAtDate) {
				// Setting a completion date marks goal done
				updated.done = true;
				updated.completedAt = new Date(draft.completedAtDate + 'T12:00:00').getTime();
			} else if (updated.done && !draft.completedAtDate) {
				// Done but date cleared — preserve existing completedAt
			}
			return updated;
		});
	}

	return [
		...goals,
		normalizeGoalRecord({
			...normalizedDraft,
			id: createId('goal_'),
			done: false,
			subtasks: [],
			created: (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })()
		})
	];
}

function pluralize(value: number, singular: string, plural = `${singular}s`): string {
	return `${value} ${value === 1 ? singular : plural}`;
}

export function deadlineState(
	deadline: string,
	today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })()
): DeadlineInfo {
	if (!deadline) return { label: 'No deadline', tone: 'neutral', daysRemaining: null };

	const deadlineDate = new Date(`${deadline}T12:00:00`);
	const todayDate = new Date(`${today}T12:00:00`);
	const diff = Math.round((deadlineDate.getTime() - todayDate.getTime()) / 86_400_000);

	if (diff < 0) {
		return {
			label: `${Math.abs(diff)}d over`,
			tone: 'overdue',
			daysRemaining: diff
		};
	}
	if (diff === 0) return { label: 'Due today', tone: 'today', daysRemaining: 0 };
	if (diff <= 7) {
		return { label: `${diff}d left`, tone: 'soon', daysRemaining: diff };
	}
	return { label: `${diff}d left`, tone: 'neutral', daysRemaining: diff };
}

export interface SubtaskDraft {
	name: string;
	notes: string;
	deadline: string;
	personIds?: string[];
	completedAt?: string;
}

function findSubtaskById(subtasks: SubtaskRecord[], targetId: string): SubtaskRecord | null {
	for (const subtask of subtasks) {
		if (subtask.id === targetId) return subtask;
		const found = findSubtaskById(subtask.subtasks as SubtaskRecord[], targetId);
		if (found) return found;
	}
	return null;
}

function addSubtaskToTree(
	subtasks: SubtaskRecord[],
	parentId: string | null,
	draft: SubtaskDraft,
	inheritedPersonIds: string[]
): SubtaskRecord[] {
	// Use !== undefined so an explicitly empty [] is honoured (not treated as "unset")
	const hasExplicitPersonIds = draft.personIds !== undefined;
	const chosenPersonIds = uniqueIds(hasExplicitPersonIds ? draft.personIds! : inheritedPersonIds);

	if (!parentId) {
		return [
			...subtasks,
			normalizeSubtaskRecord({
				id: createId('st_'),
				name: draft.name,
				notes: draft.notes,
				deadline: draft.deadline,
				personIds: chosenPersonIds,
				status: 'not-started',
				subtasks: []
			})
		];
	}

	return subtasks.map((subtask) => {
		if (subtask.id === parentId) {
			const childPersonIds = uniqueIds([...inheritedPersonIds, ...(subtask.personIds ?? [])]);
			return {
				...subtask,
				subtasks: [
					...(subtask.subtasks as SubtaskRecord[]),
					normalizeSubtaskRecord({
						id: createId('st_'),
						name: draft.name,
						notes: draft.notes,
						deadline: draft.deadline,
						personIds: hasExplicitPersonIds ? chosenPersonIds : uniqueIds(childPersonIds),
						status: 'not-started',
						subtasks: []
					})
				]
			};
		}
		return {
			...subtask,
			subtasks: addSubtaskToTree(
				subtask.subtasks as SubtaskRecord[],
				parentId,
				draft,
				inheritedPersonIds
			)
		};
	});
}

function updateSubtaskInTree(
	subtasks: SubtaskRecord[],
	targetId: string,
	draft: SubtaskDraft
): SubtaskRecord[] {
	return subtasks.map((subtask) => {
		if (subtask.id === targetId) {
			const updated: SubtaskRecord = {
				...subtask,
				name: draft.name,
				text: draft.name,
				notes: draft.notes,
				deadline: draft.deadline,
				personIds: draft.personIds ?? subtask.personIds ?? []
			};
			if (draft.completedAt !== undefined) {
				(updated as unknown as Record<string, unknown>).completedAt = draft.completedAt
					? new Date(draft.completedAt + 'T12:00:00').getTime()
					: null;
			}
			return updated;
		}
		return {
			...subtask,
			subtasks: updateSubtaskInTree(subtask.subtasks as SubtaskRecord[], targetId, draft)
		};
	});
}

function removeSubtaskFromTree(subtasks: SubtaskRecord[], targetId: string): SubtaskRecord[] {
	return subtasks
		.filter((subtask) => subtask.id !== targetId)
		.map((subtask) => ({
			...subtask,
			subtasks: removeSubtaskFromTree(subtask.subtasks as SubtaskRecord[], targetId)
		}));
}

export function addSubtaskToGoal(
	goal: GoalRecord,
	parentId: string | null,
	draft: SubtaskDraft
): GoalRecord {
	const inheritedPersonIds = uniqueIds(goal.peopleTagged ?? goal.personIds ?? []);
	return {
		...goal,
		subtasks: addSubtaskToTree(
			goal.subtasks as SubtaskRecord[],
			parentId,
			draft,
			inheritedPersonIds
		)
	};
}

export function updateSubtaskInGoal(
	goal: GoalRecord,
	subtaskId: string,
	draft: SubtaskDraft
): GoalRecord {
	return {
		...goal,
		subtasks: updateSubtaskInTree(goal.subtasks as SubtaskRecord[], subtaskId, draft)
	};
}

export function deleteSubtaskFromGoal(goal: GoalRecord, subtaskId: string): GoalRecord {
	return {
		...goal,
		subtasks: removeSubtaskFromTree(goal.subtasks as SubtaskRecord[], subtaskId)
	};
}

export function getSubtaskById(goal: GoalRecord, subtaskId: string): SubtaskRecord | null {
	return findSubtaskById(goal.subtasks as SubtaskRecord[], subtaskId);
}
