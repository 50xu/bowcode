import type { LinearWorkflowState } from '@/shared/types';

const WORKFLOW_ORDER: Record<LinearWorkflowState['type'], number> = {
  triage: 0,
  backlog: 1,
  unstarted: 2,
  started: 3,
  completed: 4,
  canceled: 5,
};

/** Used by the board to order team workflow columns by lifecycle and position. */
export function orderedStates(states: LinearWorkflowState[]) {
  return [...states].sort(
    (first, second) =>
      WORKFLOW_ORDER[first.type] - WORKFLOW_ORDER[second.type] ||
      first.position - second.position,
  );
}
