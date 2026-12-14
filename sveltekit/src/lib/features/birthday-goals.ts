/**
 * Auto-generates birthday goals for people with birthdays in the next 28 days.
 * Mirrors legacy src/tabs/goals.js ensureImportantDateGoals().
 */
import type { Goal, Person } from '$lib/types/domain';

const BIRTHDAY_WINDOW_DAYS = 28;

function todayKey(): string {
	const d = new Date();
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function daysUntil(dateStr: string): number {
	const now = new Date();
	now.setHours(0, 0, 0, 0);
	const target = new Date(dateStr + 'T12:00:00');
	return Math.round((target.getTime() - now.getTime()) / 86400000);
}

function nextBirthdayDate(birthday: string, now: Date): string | null {
	const isMonthDay = /^\d{2}-\d{2}$/.test(birthday);
	const year = now.getFullYear();

	let month: number, day: number;
	if (isMonthDay) {
		[month, day] = birthday.split('-').map(Number);
	} else {
		const parts = birthday.split('-').map(Number);
		if (parts.length < 3) return null;
		[, month, day] = parts;
	}

	const thisYear = new Date(year, month - 1, day);
	thisYear.setHours(0, 0, 0, 0);
	const today = new Date(now);
	today.setHours(0, 0, 0, 0);

	if (thisYear >= today) {
		return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
	}
	return `${year + 1}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function ageOnDate(birthday: string, targetDate: string): number | null {
	if (/^\d{2}-\d{2}$/.test(birthday)) return null; // no birth year
	const birthYear = parseInt(birthday.split('-')[0]);
	const targetYear = parseInt(targetDate.split('-')[0]);
	return targetYear - birthYear;
}

function ordinal(n: number): string {
	const s = ['th', 'st', 'nd', 'rd'];
	const v = n % 100;
	return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function offsetDate(dateStr: string, days: number): string {
	const d = new Date(dateStr + 'T12:00:00');
	d.setDate(d.getDate() + days);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function uid(): string {
	return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export interface BirthdayGoalResult {
	goals: Goal[];
	importantDateGoalCreated: Record<string, boolean>;
}

export function ensureBirthdayGoals(
	goals: Goal[],
	people: Person[],
	importantDateGoalCreated: Record<string, boolean>,
	now: Date = new Date()
): BirthdayGoalResult {
	const updatedGoals = [...goals];
	const flags = { ...importantDateGoalCreated };

	for (const person of people) {
		if (!person.birthday || !person.id) continue;

		const nextBd = nextBirthdayDate(person.birthday, now);
		if (!nextBd) continue;

		const daysLeft = daysUntil(nextBd);
		const bdYear = nextBd.split('-')[0];
		const flag = `${person.id}:birthday:${bdYear}`;

		// Already created this year
		if (flags[flag]) continue;

		// Only create within the window
		if (daysLeft < 0 || daysLeft > BIRTHDAY_WINDOW_DAYS) continue;

		// Check if a goal with this key already exists
		if (updatedGoals.some(g => g.importantDateKey === flag)) {
			flags[flag] = true;
			continue;
		}

		const age = ageOnDate(person.birthday, nextBd);
		const label = age ? `${ordinal(age)} Birthday` : 'Birthday';
		const prepDeadline = offsetDate(nextBd, -14);
		const today = todayKey();
		const prepDate = prepDeadline < today ? today : prepDeadline;

		const newGoal: Goal = {
			id: uid(),
			name: `${person.name} — ${label}`,
			deadline: nextBd,
			category: 'c4',
			color: 0,
			done: false,
			peopleTagged: [person.id],
			importantDateKey: flag,
			subtasks: [
				{ id: uid(), name: 'Get gift', status: 'not-started', notes: '', deadline: prepDate, subtasks: [], personIds: [person.id] },
				{ id: uid(), name: 'Write birthday letter', status: 'not-started', notes: '', deadline: prepDate, subtasks: [], personIds: [person.id] },
				{ id: uid(), name: 'Call / send birthday text', status: 'not-started', notes: '', deadline: nextBd, subtasks: [], personIds: [person.id] }
			]
		};

		updatedGoals.push(newGoal);
		flags[flag] = true;
	}

	return { goals: updatedGoals, importantDateGoalCreated: flags };
}
