import { describe, expect, it } from 'vitest';

import {
	buildMoodCalendarMonth,
	createMoodDraftFromEntry,
	getMoodSummary,
	upsertMoodEntry
} from './mood';

describe('mood helpers', () => {
	it('reads legacy mood entries into a single daily draft', () => {
		const draft = createMoodDraftFromEntry('2026-03-05', {
			overall: 4,
			stress: 2,
			sleep: 7.5,
			note: 'Steady day',
			evening: { mood: 4, energy: 5, gratitude: '', note: 'Wrapped up well' }
		});

		expect(draft).toMatchObject({
			date: '2026-03-05',
			mood: 4,
			energy: 5,
			stress: 2,
			sleepHours: 7.5,
			notes: 'Steady day'
		});
	});

	it('writes a daily entry while preserving legacy-compatible fields', () => {
		const next = upsertMoodEntry(undefined, {
			date: '2026-03-05',
			mood: 5,
			energy: 4,
			stress: 3,
			sleepHours: 8,
			notes: 'Felt calm'
		});

		expect(next).toMatchObject({
			overall: 5,
			stress: 3,
			sleep: 8,
			note: 'Felt calm',
			morning: { mood: 5, energy: 4, note: 'Felt calm' },
			evening: { mood: 5, energy: 4, note: 'Felt calm' }
		});
	});

	it('builds calendar cells and summary averages', () => {
		const log = {
			'2026-03-02': upsertMoodEntry(undefined, {
				date: '2026-03-02',
				mood: 5,
				energy: 4,
				stress: 2,
				sleepHours: 8,
				notes: ''
			}),
			'2026-03-03': upsertMoodEntry(undefined, {
				date: '2026-03-03',
				mood: 3,
				energy: 3,
				stress: 4,
				sleepHours: 7,
				notes: ''
			})
		};

		const summary = getMoodSummary(log);
		const calendar = buildMoodCalendarMonth('2026-03', log);

		expect(summary.avgMood).toBe(4);
		expect(summary.avgSleep).toBe(7.5);
		expect(summary.entryCount).toBe(2);
		expect(calendar).toHaveLength(35);
		expect(calendar.find((cell) => cell.date === '2026-03-02')).toMatchObject({
			hasEntry: true,
			mood: 5
		});
	});
});
