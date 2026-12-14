import { describe, expect, it } from 'vitest';

import {
	addSubtaskToGoal,
	calculateGoalProgress,
	deadlineState,
	normalizeGoalRecord,
	restoreSubtaskInGoal,
	saveGoalRecord,
	setSubtaskWontDo,
	toggleGoalRecordCompletion,
	type GoalRecord,
	type SubtaskRecord
} from './goals';

describe('goal helpers', () => {
	it('normalizes legacy goal and subtask shapes', () => {
		const goal = normalizeGoalRecord({
			id: 'g1',
			title: 'Launch portfolio',
			catId: 'c1',
			personIds: ['p1'],
			subtasks: [
				{
					id: 's1',
					text: 'Outline case studies',
					done: true,
					subtasks: [
						{ id: 's2', text: 'Draft intro', done: false, subtasks: [] } as Partial<SubtaskRecord>
					]
				} as Partial<SubtaskRecord>
			]
		} as Partial<GoalRecord>);

		expect(goal.name).toBe('Launch portfolio');
		expect(goal.category).toBe('c1');
		expect(goal.peopleTagged).toEqual(['p1']);
		expect(goal.subtasks[0]).toMatchObject({
			name: 'Outline case studies',
			status: 'done'
		});
		expect(goal.subtasks[0]?.subtasks[0]).toMatchObject({
			name: 'Draft intro',
			status: 'not-started'
		});
	});

	it('creates and updates goals in typed shape', () => {
		const created = saveGoalRecord([], {
			name: 'Practice piano',
			deadline: '2026-03-10',
			category: 'c2',
			peopleTagged: ['p9'],
			color: 0
		});
		const first = created[0];

		expect(first).toMatchObject({
			name: 'Practice piano',
			category: 'c2',
			peopleTagged: ['p9']
		});

		const updated = saveGoalRecord(created, {
			id: first!.id,
			name: 'Practice piano daily',
			deadline: '2026-03-12',
			category: 'c2',
			peopleTagged: ['p9'],
			color: 0
		});

		expect(updated[0]?.name).toBe('Practice piano daily');
		expect(updated[0]?.deadline).toBe('2026-03-12');
	});

	it('toggles completion recursively and reports deadline state', () => {
		const goal = normalizeGoalRecord({
			id: 'g2',
			name: 'Deep work plan',
			subtasks: [
				{
					id: 's1',
					name: 'Plan the week',
					status: 'not-started',
					subtasks: [
						{
							id: 's2',
							name: 'Block calendar',
							status: 'in-progress',
							subtasks: [],
							notes: '',
							deadline: ''
						}
					]
				} as Partial<SubtaskRecord>
			]
		} as Partial<GoalRecord>);

		const toggled = toggleGoalRecordCompletion(goal, 's1');
		const progress = calculateGoalProgress(toggled);

		expect(toggled.subtasks[0]).toMatchObject({ status: 'done' });
		expect(toggled.subtasks[0]?.subtasks[0]).toMatchObject({ status: 'done' });
		expect(progress).toMatchObject({ total: 2, completed: 2, wontDo: 0, percent: 100 });
		expect(deadlineState('2026-03-10', '2026-03-11')).toMatchObject({
			tone: 'overdue',
			label: '1d over'
		});
	});

	it('adds a subtask with its own tagged person instead of copying the goal tags', () => {
		const goal = normalizeGoalRecord({
			id: 'g3',
			name: 'Main Goal',
			deadline: '2026-03-10',
			category: 'c2',
			peopleTagged: ['p1'],
			personIds: ['p1'],
			subtasks: []
		} as Partial<GoalRecord>);

		const updated = addSubtaskToGoal(goal, null, {
			name: 'Task for someone else',
			notes: '',
			deadline: '2026-03-11',
			personIds: ['p2']
		});

		expect(updated.subtasks).toHaveLength(1);
		expect(updated.subtasks[0]?.personIds).toEqual(['p2']);
		expect(updated.peopleTagged).toEqual(['p1']);
	});

	it('excludes wont_do subtasks from progress denominator without counting as completed', () => {
		const goal = normalizeGoalRecord({
			id: 'g4',
			name: 'Mixed progress',
			subtasks: [
				{ id: 's1', name: 'Done one', status: 'done', subtasks: [], notes: '', deadline: '' },
				{ id: 's2', name: 'Open one', status: 'not-started', subtasks: [], notes: '', deadline: '' },
				{ id: 's3', name: 'Skipped', status: 'wont_do', subtasks: [], notes: '', deadline: '' }
			]
		} as Partial<GoalRecord>);

		expect(calculateGoalProgress(goal)).toMatchObject({
			total: 2,
			completed: 1,
			wontDo: 1,
			percent: 50
		});
	});

	it('marks and restores wont_do on a subtask without deleting data', () => {
		const goal = normalizeGoalRecord({
			id: 'g5',
			name: 'Restore test',
			subtasks: [
				{ id: 's1', name: 'Maybe later', status: 'not-started', subtasks: [], notes: '', deadline: '' }
			]
		} as Partial<GoalRecord>);

		const skipped = setSubtaskWontDo(goal, 's1');
		expect(skipped.subtasks[0]).toMatchObject({ status: 'wont_do', done: false });

		const restored = restoreSubtaskInGoal(skipped, 's1');
		expect(restored.subtasks[0]).toMatchObject({ status: 'not-started', done: false });
	});
});
