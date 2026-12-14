import { describe, expect, it } from 'vitest';

import { buildInsightsSnapshot, getHabitCompletionRateForDate } from './insights';
import type { LegacyMoodEntry } from './mood';

describe('insights helpers', () => {
	it('calculates habit completion for a scheduled day', () => {
		const rate = getHabitCompletionRateForDate(
			[
				{
					id: 'h1',
					name: 'Walk',
					category: 'c1',
					color: 0,
					freq: 'daily',
					days: [],
					type: 'build',
					archived: false
				},
				{
					id: 'h2',
					name: 'Read',
					category: 'c2',
					color: 1,
					freq: 'weekdays',
					days: [],
					type: 'build',
					archived: false
				}
			],
			{
				'2026-03-02:h1': { date: '2026-03-02', habit_id: 'h1', done: true, notes: '' }
			},
			'2026-03-02'
		);

		expect(rate).toBe(0.5);
	});

	it('aggregates habits, mood, goals, and social counts into one snapshot', () => {
		// Use LegacyMoodEntry which supports overall/sleep/stress fields
		const moodData: Record<string, LegacyMoodEntry> = {
			'2026-03-01': { overall: 3, sleep: 7, stress: 4, note: '' },
			'2026-03-02': { overall: 5, sleep: 8, stress: 2, note: '' }
		};

		const snapshot = buildInsightsSnapshot(
			{
				habits: [
					{
						id: 'h1',
						name: 'Walk',
						category: 'c1',
						color: 0,
						freq: 'daily',
						days: [],
						type: 'build',
						archived: false
					}
				],
				logs: {
					'2026-03-01:h1': { date: '2026-03-01', habit_id: 'h1', done: true, notes: '' },
					'2026-03-02:h1': { date: '2026-03-02', habit_id: 'h1', done: false, notes: '' }
				},
				mood: moodData,
				goals: [
					{
						id: 'g1',
						name: 'Launch portfolio',
						deadline: '2026-03-10',
						category: 'c1',
						color: 0,
						done: false,
						subtasks: [
							{ id: 's1', name: 'Outline', status: 'done', subtasks: [], notes: '', deadline: '' },
							{
								id: 's2',
								name: 'Draft',
								status: 'in-progress',
								subtasks: [],
								notes: '',
								deadline: ''
							}
						],
						peopleTagged: []
					}
				],
				social: {
					'2026-03-02': [
						{
							sessionId: 'ss1',
							people: ['p1', 'p2'],
							type: 'saw',
							rating: 4,
							note: '',
							place: '',
							category: '',
							isGroup: true,
							sharedRating: 4
						}
					]
				}
			},
			{ today: '2026-03-02', habitWindowDays: 2, moodWindowDays: 7 }
		);

		expect(snapshot.habits).toMatchObject({ scheduled: 2, completed: 1, rate: 0.5 });
		expect(snapshot.mood).toMatchObject({ avgMood: 4, avgSleep: 7.5, trend: 'up' });
		expect(snapshot.goals).toMatchObject({
			totalGoals: 1,
			totalTasks: 2,
			completedTasks: 1,
			progress: 50
		});
		expect(snapshot.social).toMatchObject({ interactions: 1, peopleTouched: 2 });
	});
});
