import type { GoalRecord, SubtaskRecord } from './goals';

export interface CompletionMetric {
	completed: number;
	total: number;
	percent: number;
}

export interface TimeToCompletionMetric {
	medianDays: number;
	min: number;
	max: number;
	sampleSize: number;
}

export interface VelocityPeriod {
	period: string;
	count: number;
	change: number; // -100 to +Infinity (percent)
}

export interface CategoryCompletion {
	name: string;
	percent: number;
	count: string; // "X/Y"
}

export interface OverdueStatus {
	overdue: Array<GoalRecord | SubtaskRecord>;
	atRisk: Array<GoalRecord | SubtaskRecord>;
}

// ─── Flatten goals and subtasks ───────────────────────────────────────────

function flattenSubtasks(subtasks: SubtaskRecord[], depth = 0): SubtaskRecord[] {
	const result: SubtaskRecord[] = [];
	for (const st of subtasks ?? []) {
		result.push(st);
		if (st.subtasks?.length) result.push(...flattenSubtasks(st.subtasks, depth + 1));
	}
	return result;
}

export function flattenGoalsAndSubtasks(
	goals: GoalRecord[]
): Array<GoalRecord | SubtaskRecord> {
	const result: Array<GoalRecord | SubtaskRecord> = [];
	for (const goal of goals) {
		result.push(goal);
		if (goal.subtasks?.length) result.push(...flattenSubtasks(goal.subtasks));
	}
	return result;
}

// ─── Completion Rate ────────────────────────────────────────────────────────

function getDateRange(
	period: 'week' | 'month' | 'all'
): { start: Date; end: Date } {
	const end = new Date();
	end.setHours(23, 59, 59, 999);

	const start = new Date(end);
	if (period === 'week') {
		start.setDate(start.getDate() - 7);
	} else if (period === 'month') {
		start.setMonth(start.getMonth() - 1);
	} else {
		// all-time: arbitrary far past
		start.setFullYear(2000);
	}
	start.setHours(0, 0, 0, 0);

	return { start, end };
}

function getCreatedDate(item: GoalRecord | SubtaskRecord): Date | null {
	const goalRecord = item as GoalRecord;
	const created = goalRecord.created;
	if (!created) return null;
	try {
		const d = new Date(created);
		return isNaN(d.getTime()) ? null : d;
	} catch {
		return null;
	}
}

export function computeCompletionRate(
	goals: GoalRecord[],
	period: 'week' | 'month' | 'all'
): CompletionMetric {
	const { start, end } = getDateRange(period);
	const flat = flattenGoalsAndSubtasks(goals);

	let total = 0;
	let completed = 0;

	for (const item of flat) {
		const createdDate = getCreatedDate(item);
		if (!createdDate || createdDate < start || createdDate > end) continue;
		total++;
		if (item.done) completed++;
	}

	return {
		completed,
		total,
		percent: total === 0 ? 0 : Math.round((completed / total) * 100)
	};
}

// ─── Average Time-to-Completion ────────────────────────────────────────────

export function computeAverageTimeToCompletion(goals: GoalRecord[]): TimeToCompletionMetric {
	const flat = flattenGoalsAndSubtasks(goals);
	const durations: number[] = [];

	for (const item of flat) {
		if (!item.done || !item.completedAt) continue;
		const createdDate = getCreatedDate(item);
		if (!createdDate) continue;

		const completedDate = new Date(item.completedAt);
		if (isNaN(completedDate.getTime())) continue;

		const days = (completedDate.getTime() - createdDate.getTime()) / (1000 * 60 * 60 * 24);
		if (days >= 0) durations.push(days);
	}

	if (durations.length === 0) {
		return { medianDays: 0, min: 0, max: 0, sampleSize: 0 };
	}

	durations.sort((a, b) => a - b);
	const median = durations.length % 2 === 0
		? (durations[durations.length / 2 - 1] + durations[durations.length / 2]) / 2
		: durations[Math.floor(durations.length / 2)];

	return {
		medianDays: Math.round(median * 10) / 10,
		min: Math.round(durations[0] * 10) / 10,
		max: Math.round(durations[durations.length - 1] * 10) / 10,
		sampleSize: durations.length
	};
}

// ─── Velocity Trend ────────────────────────────────────────────────────────

// Week key = Monday of the week as YYYY-MM-DD. Globally unique even when
// the 8-week window crosses month boundaries (the previous "week of month"
// formula collided e.g. last week of March with the first week of April,
// which crashed the velocity chart with each_key_duplicate).
function mondayKey(d: Date): string {
	const m = new Date(d);
	const day = m.getDay() || 7;
	m.setDate(m.getDate() - (day - 1));
	m.setHours(0, 0, 0, 0);
	return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}-${String(m.getDate()).padStart(2, '0')}`;
}

export function computeVelocityTrend(
	goals: GoalRecord[],
	periodCount = 8
): VelocityPeriod[] {
	const flat = flattenGoalsAndSubtasks(goals);
	const now = new Date();

	const periodMap: Record<string, number> = {};
	const periods: string[] = [];

	for (let i = periodCount - 1; i >= 0; i--) {
		const d = new Date(now);
		d.setDate(d.getDate() - i * 7);
		const key = mondayKey(d);
		periods.push(key);
		periodMap[key] = 0;
	}

	for (const item of flat) {
		if (!item.done || !item.completedAt) continue;
		const completed = new Date(item.completedAt);
		if (isNaN(completed.getTime())) continue;
		const key = mondayKey(completed);
		if (key in periodMap) periodMap[key]++;
	}

	// Build result with percent change
	const result: VelocityPeriod[] = [];
	let prevCount = 0;
	for (const period of periods) {
		const count = periodMap[period] ?? 0;
		let change = 0;
		if (prevCount > 0) {
			change = Math.round(((count - prevCount) / prevCount) * 100);
		}
		result.push({ period, count, change });
		prevCount = count;
	}

	return result;
}

// ─── Completion by Category ────────────────────────────────────────────────

export function computeCompletionByCategory(
	goals: GoalRecord[],
	categories: Array<{ id: string; name: string }>
): CategoryCompletion[] {
	const flat = flattenGoalsAndSubtasks(goals);
	const catMap: Record<string, { total: number; completed: number }> = {};

	// Initialize categories
	for (const cat of categories) {
		catMap[cat.id] = { total: 0, completed: 0 };
	}
	catMap['uncategorized'] = { total: 0, completed: 0 };

	// Count by category
	for (const goal of goals) {
		const catId = goal.category || 'uncategorized';
		if (!(catId in catMap)) catMap[catId] = { total: 0, completed: 0 };
		catMap[catId].total++;
		if (goal.done) catMap[catId].completed++;

		// Subtasks also use goal's category
		const subs = flattenSubtasks(goal.subtasks ?? []);
		for (const sub of subs) {
			catMap[catId].total++;
			if (sub.done) catMap[catId].completed++;
		}
	}

	// Build result
	const result: CategoryCompletion[] = [];
	for (const [catId, stats] of Object.entries(catMap)) {
		if (stats.total === 0) continue;
		const cat = categories.find((c) => c.id === catId);
		const name = cat?.name ?? (catId === 'uncategorized' ? 'Uncategorized' : catId);
		const percent = Math.round((stats.completed / stats.total) * 100);
		result.push({
			name,
			percent,
			count: `${stats.completed}/${stats.total}`
		});
	}

	return result;
}

// ─── Overdue and At-Risk ───────────────────────────────────────────────────

export function computeOverdueItems(goals: GoalRecord[]): OverdueStatus {
	const flat = flattenGoalsAndSubtasks(goals);
	const today = new Date();
	today.setHours(0, 0, 0, 0);

	const sevenDaysOut = new Date(today);
	sevenDaysOut.setDate(sevenDaysOut.getDate() + 7);

	const overdue: Array<GoalRecord | SubtaskRecord> = [];
	const atRisk: Array<GoalRecord | SubtaskRecord> = [];

	for (const item of flat) {
		if (item.done || !item.deadline) continue;

		const deadline = new Date(item.deadline + 'T00:00:00');
		if (isNaN(deadline.getTime())) continue;

		if (deadline < today) {
			overdue.push(item);
		} else if (deadline <= sevenDaysOut) {
			atRisk.push(item);
		}
	}

	return { overdue, atRisk };
}
