import type { MoodEntry, MoodLog } from '$lib/types/domain';

export interface LegacyMoodEntry extends MoodEntry {
	overall?: number;
	stress?: number;
	sleep?: number;
	note?: string;
	updatedAt?: string;
	morning?: { mood?: number; energy?: number; note?: string };
	evening?: { mood?: number; energy?: number; note?: string; gratitude?: string };
}

export interface MoodDraft {
	date: string;
	mood: number;
	energy: number;
	stress: number;
	sleepHours: number | null;
	notes: string;
}

export interface MoodCalendarCell {
	date: string;
	inMonth: boolean;
	hasEntry: boolean;
	mood: number | null;
}

export interface MoodSummary {
	entryCount: number;
	avgMood: number | null;
	avgSleep: number | null;
	avgStress: number | null;
}

const DEFAULT_MOOD = 3;
const DEFAULT_ENERGY = 3;
const DEFAULT_STRESS = 3;

function clampScale(value: number | undefined, fallback: number): number {
	if (typeof value !== 'number' || Number.isNaN(value)) return fallback;
	return Math.min(5, Math.max(1, Math.round(value)));
}

function roundToSingleDecimal(value: number | null): number | null {
	if (value == null || Number.isNaN(value)) return null;
	return Math.round(value * 10) / 10;
}

function average(values: number[]): number | null {
	if (!values.length) return null;
	return roundToSingleDecimal(values.reduce((sum, value) => sum + value, 0) / values.length);
}

export function createMoodDraftFromEntry(
	date: string,
	entry: MoodEntry | LegacyMoodEntry | undefined
): MoodDraft {
	const legacyEntry = entry as LegacyMoodEntry | undefined;

	return {
		date,
		mood: clampScale(
			legacyEntry?.overall ?? entry?.evening?.mood ?? entry?.morning?.mood,
			DEFAULT_MOOD
		),
		energy: clampScale(entry?.evening?.energy ?? entry?.morning?.energy, DEFAULT_ENERGY),
		stress: clampScale(legacyEntry?.stress, DEFAULT_STRESS),
		sleepHours:
			typeof legacyEntry?.sleep === 'number' && !Number.isNaN(legacyEntry.sleep)
				? legacyEntry.sleep
				: null,
		notes: legacyEntry?.note ?? entry?.evening?.note ?? entry?.morning?.note ?? ''
	};
}

export function upsertMoodEntry(
	existing: MoodEntry | LegacyMoodEntry | undefined,
	draft: MoodDraft
): LegacyMoodEntry {
	const base = (existing ?? {}) as LegacyMoodEntry;
	const trimmedNotes = draft.notes.trim();

	return {
		...base,
		overall: draft.mood,
		stress: draft.stress,
		sleep: draft.sleepHours ?? undefined,
		note: trimmedNotes,
		updatedAt: new Date().toISOString(),
		morning: {
			...(base.morning ?? {}),
			mood: draft.mood,
			energy: draft.energy,
			note: trimmedNotes
		},
		evening: {
			...(base.evening ?? {}),
			mood: draft.mood,
			energy: draft.energy,
			gratitude: base.evening?.gratitude ?? '',
			note: trimmedNotes
		}
	};
}

export function getMoodSummary(
	log: MoodLog | Record<string, MoodEntry | LegacyMoodEntry>
): MoodSummary {
	const entries = Object.values(log)
		.filter((entry): entry is MoodEntry | LegacyMoodEntry => !!entry)
		.map((entry) => createMoodDraftFromEntry('', entry));

	return {
		entryCount: entries.length,
		avgMood: average(entries.map((entry) => entry.mood)),
		avgSleep: average(
			entries
				.map((entry) => entry.sleepHours)
				.filter((value): value is number => typeof value === 'number')
		),
		avgStress: average(entries.map((entry) => entry.stress))
	};
}

export function buildMoodCalendarMonth(
	yearMonth: string,
	log: MoodLog | Record<string, MoodEntry | LegacyMoodEntry>
): MoodCalendarCell[] {
	const [yearText, monthText] = yearMonth.split('-');
	const year = Number.parseInt(yearText ?? '', 10);
	const month = Number.parseInt(monthText ?? '', 10);
	if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) return [];

	const firstOfMonth = new Date(Date.UTC(year, month - 1, 1));
	const start = new Date(firstOfMonth);
	start.setUTCDate(firstOfMonth.getUTCDate() - firstOfMonth.getUTCDay());

	const lastOfMonth = new Date(Date.UTC(year, month, 0));
	const end = new Date(lastOfMonth);
	end.setUTCDate(lastOfMonth.getUTCDate() + (6 - lastOfMonth.getUTCDay()));

	const cells: MoodCalendarCell[] = [];
	const cursor = new Date(start);
	while (cursor <= end) {
		const date = cursor.toISOString().slice(0, 10);
		const entry = log[date] as MoodEntry | LegacyMoodEntry | undefined;
		cells.push({
			date,
			inMonth: cursor.getUTCMonth() === month - 1,
			hasEntry: !!entry,
			mood: entry ? createMoodDraftFromEntry(date, entry).mood : null
		});
		cursor.setUTCDate(cursor.getUTCDate() + 1);
	}

	return cells;
}
