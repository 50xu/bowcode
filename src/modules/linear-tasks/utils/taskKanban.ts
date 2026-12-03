import type { LinearWorkflowState } from '@/shared/types';

const WORKFLOW_ORDER: Record<string, number> = {
  triage: 0,
  backlog: 1,
  unstarted: 2,
  started: 3,
  completed: 4,
  canceled: 5,
  duplicate: 6,
};
// Unknown future state types go last instead of producing NaN comparisons.
const UNKNOWN_STATE_ORDER = 7;

function workflowOrder(type: string) {
  return WORKFLOW_ORDER[type] ?? UNKNOWN_STATE_ORDER;
}

/** Used by the board to order team workflow columns by lifecycle and position. */
export function orderedStates(states: LinearWorkflowState[]) {
  return [...states].sort(
    (first, second) =>
      workflowOrder(first.type) - workflowOrder(second.type) ||
      first.position - second.position,
  );
}
