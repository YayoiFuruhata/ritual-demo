import { describe, it, expect } from 'vitest';
import { saveGoalRecord, addSubtaskToGoal, updateSubtaskInGoal, normalizeGoalRecord, type GoalRecord, type SubtaskRecord } from './goals';

describe('subtask person removal', () => {
  it('removes a person from a subtask and updates the UI state', () => {
    // Create a goal with a subtask and a tagged person
    let goal = normalizeGoalRecord({
      id: 'g1',
      name: 'Main Goal',
      peopleTagged: ['p1'],
      subtasks: [
        { id: 's1', name: 'Subtask 1', personIds: ['p1'], notes: '', deadline: '', status: 'not-started', subtasks: [] }
      ]
    });
    expect(goal.subtasks[0]?.personIds).toEqual(['p1']);

    // Remove the person from the subtask
    const updatedGoal = updateSubtaskInGoal(goal, 's1', {
      name: 'Subtask 1',
      personIds: [],
      notes: '',
      deadline: ''
    });
    expect(updatedGoal.subtasks[0]?.personIds).toEqual([]);
  });

  it('should not default to goal personIds when subtask has explicitly removed persons', () => {
    // Scenario: User removes a person tag from a subtask and marks it complete
    // The bug was that the UI would use goal.peopleTagged instead of empty personIds
    let goal = normalizeGoalRecord({
      id: 'g1',
      name: 'Main Goal',
      peopleTagged: ['p1', 'p2'],
      subtasks: [
        { 
          id: 's1', 
          name: 'Subtask 1', 
          personIds: ['p1'], // had p1
          notes: '', 
          deadline: '', 
          status: 'not-started', 
          subtasks: [] 
        }
      ]
    });

    // User removes p1 and saves
    const updatedGoal = updateSubtaskInGoal(goal, 's1', {
      name: 'Subtask 1',
      personIds: [], // explicitly empty
      notes: '',
      deadline: ''
    });
    
    // Subtask should have empty personIds, not fall back to goal's
    const subtask = updatedGoal.subtasks[0];
    expect(subtask?.personIds).toEqual([]);
    if (subtask?.personIds) {
      expect(subtask.personIds.length).toBe(0); // explicitly verify it's empty, not undefined
    }
  });

  it('honours explicitly empty personIds when adding a new subtask (not falls back to goal people)', () => {
    // g42o: when user opens new subtask editor with inherited people, removes them all,
    // and saves — the new subtask should have [] personIds, not re-inherit goal people.
    const goal = normalizeGoalRecord({
      id: 'g1',
      name: 'Main Goal',
      peopleTagged: ['p1'],
      subtasks: []
    });

    const updatedGoal = addSubtaskToGoal(goal, null, {
      name: 'New Subtask',
      notes: '',
      deadline: '',
      personIds: [] // user explicitly removed all inherited people
    });

    expect(updatedGoal.subtasks[0]?.personIds).toEqual([]);
  });
});

