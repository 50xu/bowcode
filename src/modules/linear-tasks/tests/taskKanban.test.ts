import { expect, test } from 'vitest';
import { orderedStates } from '@/modules/linear-tasks/utils/taskKanban';
import { selectNextIssue } from '@/modules/linear-tasks/utils/nextIssue';
import type { LinearIssue, LinearWorkflowState } from '@/shared/types';

function state(
  id: string,
  type: LinearWorkflowState['type'],
  position = 0,
): LinearWorkflowState {
  return { id, name: id, type, position, color: '#000' };
}

test('orders workflow columns by lifecycle and then position', () => {
  const states = [
    state('done', 'completed'),
    state('later', 'started', 2),
    state('first', 'started', 1),
    state('triage', 'triage'),
  ];
  expect(orderedStates(states).map((item) => item.id)).toEqual([
    'triage',
    'first',
    'later',
    'done',
  ]);
});

test('selects my started issue before the highest priority unstarted issue', () => {
  function issue(
    id: string,
    type: LinearWorkflowState['type'],
    priority: number,
    name?: string,
  ) {
    return {
      id,
      identifier: id,
      title: id,
      state: state(id, type),
      priority,
      assignee: name ? { id: name, name, avatarUrl: null } : null,
    } as LinearIssue;
  }
  const issues = [
    issue('low', 'unstarted', 3),
    issue('high', 'unstarted', 1),
    issue('active', 'started', 4, 'Me'),
  ];
  expect(selectNextIssue(issues, 'Me')?.id).toBe('active');
  expect(selectNextIssue(issues, 'Other')?.id).toBe('high');
});

test('places duplicate and unknown state types after canceled', () => {
  const ordered = orderedStates([
    { id: 'dup', name: 'Duplicate', type: 'duplicate', color: '#000', position: 5 },
    { id: 'odd', name: 'Odd', type: 'future-type', color: '#000', position: 0 },
    { id: 'cancel', name: 'Canceled', type: 'canceled', color: '#000', position: 4 },
    { id: 'todo', name: 'Todo', type: 'unstarted', color: '#000', position: 1 },
  ]);
  expect(ordered.map((state) => state.id)).toEqual(['todo', 'cancel', 'dup', 'odd']);
});
