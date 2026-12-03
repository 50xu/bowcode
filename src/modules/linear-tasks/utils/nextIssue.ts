import type { LinearIssue } from '@/shared/types';
import { priorityOrder } from '@/modules/linear-tasks/utils/priority';

/** Used by the chat banner to choose the next active, assigned issue. */
export function selectNextIssue(issues: LinearIssue[], userName?: string) {
  const active = issues.filter((issue) => !['completed', 'canceled'].includes(issue.state.type));
  const assigned = userName ? active.filter((issue) => issue.assignee?.name === userName) : [];
  const candidates =
    assigned.length > 0 ? assigned : active.filter((issue) => issue.state.type !== 'started');
  return (
    candidates.sort(
      (first, second) =>
        (first.state.type === 'started' ? 0 : 1) - (second.state.type === 'started' ? 0 : 1) ||
        priorityOrder(first.priority) - priorityOrder(second.priority) ||
        first.sortOrder - second.sortOrder,
    )[0] ?? null
  );
}
