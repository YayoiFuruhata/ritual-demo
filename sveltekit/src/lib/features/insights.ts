import type { AppState } from '$lib/types/state';
import type { Habit, HabitLog, MoodEntry, MoodLog, SocialLog } from '$lib/types/domain';

import { getMoodSummary } from './mood';
import { calculateGoalProgress, normalizeGoalRecord } from './goals';

export interface InsightsSnapshot {
	habits: {
		scheduled: number;
		completed: number;
		rate: number | null;
	};
	mood: {
		entryCount: number;
		avgMood: number | null;
		avgSleep: number | null;
		avgStress: number | null;
		trend: 'up' | 'down' | 'flat' | 'insufficient-data';
	};
	goals: {
		totalGoals: number;
		totalTasks: number;
		completedTasks: number;
		progress: number;
	};
	social: {
		interactions: number;
		peopleTouched: number;
	};
}

interface BuildInsightsOptions {
	today?: string;
	habitWindowDays?: number;
	moodWindowDays?: number;
	socialWindowDays?: number;
}

type LegacyLogs = Record<string, HabitLog | Record<string, unknown>>;
type LegacyMoodLog = MoodLog | Record<string, MoodEntry>;

function rangeDates(today: string, days: number): string[] {
	const dates: string[] = [];
	const cursor = new Date(`${today}T12:00:00`);
	for (let index = 0; index < days; index += 1) {
		dates.unshift(cursor.toISOString().slice(0, 10));
		cursor.setDate(cursor.getDate() - 1);
	}
	return dates;
}

function isHabitScheduled(habit: Habit, dateKey: string): boolean {
	const day = new Date(`${dateKey}T12:00:00`).getDay();
	if (habit.archived) return false;
	if (habit.freq === 'daily') return true;
	if (habit.freq === 'weekdays') return day >= 1 && day <= 5;
	if (habit.freq === 'weekends') return day === 0 || day === 6;
	if (habit.freq === 'custom') return habit.days.includes(day);
	return false;
}

function readLegacyHabitLog(logs: LegacyLogs, dateKey: string, habitId: string): unknown {
	const direct = logs[`${dateKey}:${habitId}`];
	if (direct && typeof direct === 'object' && 'done' in direct) {
		return (direct as HabitLog).done;
	}
	const nested = logs[dateKey];
	if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
		return (nested as Record<string, unknown>)[habitId];
	}
	return undefined;
}

export function getHabitCompletionRateForDate(
	habits: Habit[],
	logs: LegacyLogs,
	dateKey: string
): number | null {
	const scheduled = habits.filter((habit) => isHabitScheduled(habit, dateKey));
	if (!scheduled.length) return null;

	const completed = scheduled.filter((habit) => {
		const value = readLegacyHabitLog(logs, dateKey, habit.id);
		if (habit.type === 'break') return value === 'kept';
		return value === true || value === 'done' || value === 1;
	}).length;

	return completed / scheduled.length;
}

function buildMoodWindow(log: LegacyMoodLog, dates: string[]): LegacyMoodLog {
	return dates.reduce<LegacyMoodLog>((accumulator, dateKey) => {
		const entry = log[dateKey];
		if (entry) accumulator[dateKey] = entry;
		return accumulator;
	}, {});
}

function deriveMoodTrend(log: LegacyMoodLog): InsightsSnapshot['mood']['trend'] {
	const ordered = Object.entries(log)
		.sort(([left], [right]) => left.localeCompare(right))
		.map(([, entry]) => entry);

	if (ordered.length < 2) return 'insufficient-data';

	const first = getMoodSummary({ first: ordered[0]! }).avgMood ?? 0;
	const last = getMoodSummary({ last: ordered[ordered.length - 1]! }).avgMood ?? 0;
	if (Math.abs(last - first) < 0.3) return 'flat';
	return last > first ? 'up' : 'down';
}

function summarizeGoals(goals: AppState['goals']): InsightsSnapshot['goals'] {
	let totalTasks = 0;
	let completedTasks = 0;

	for (const rawGoal of goals) {
		const progress = calculateGoalProgress(normalizeGoalRecord(rawGoal));
		totalTasks += progress.total;
		completedTasks += progress.completed;
	}

	return {
		totalGoals: goals.length,
		totalTasks,
		completedTasks,
		progress: totalTasks ? Math.round((completedTasks / totalTasks) * 100) : 0
	};
}

function summarizeSocial(log: SocialLog, dates: string[]): InsightsSnapshot['social'] {
	let interactions = 0;
	const people = new Set<string>();

	for (const date of dates) {
		const sessions = log[date];
		if (!Array.isArray(sessions)) continue;
		interactions += sessions.length;
		for (const session of sessions) {
			for (const personId of session.people) {
				people.add(personId);
			}
		}
	}

	return { interactions, peopleTouched: people.size };
}

export function buildInsightsSnapshot(
	state: Pick<AppState, 'habits' | 'logs' | 'mood' | 'goals' | 'social'>,
	options: BuildInsightsOptions = {}
): InsightsSnapshot {
	const today = options.today ?? (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
	const habitDates = rangeDates(today, options.habitWindowDays ?? 7);
	const moodDates = rangeDates(today, options.moodWindowDays ?? 14);
	const socialDates = rangeDates(today, options.socialWindowDays ?? 30);

	let scheduled = 0;
	let completed = 0;

	for (const dateKey of habitDates) {
		const rate = getHabitCompletionRateForDate(state.habits, state.logs as LegacyLogs, dateKey);
		if (rate == null) continue;
		const dayScheduled = state.habits.filter((habit) => isHabitScheduled(habit, dateKey)).length;
		scheduled += dayScheduled;
		completed += Math.round(rate * dayScheduled);
	}

	const moodWindow = buildMoodWindow(state.mood as LegacyMoodLog, moodDates);
	const moodSummary = getMoodSummary(moodWindow);

	return {
		habits: {
			scheduled,
			completed,
			rate: scheduled ? completed / scheduled : null
		},
		mood: {
			...moodSummary,
			trend: deriveMoodTrend(moodWindow)
		},
		goals: summarizeGoals(state.goals),
		social: summarizeSocial(state.social, socialDates)
	};
}
