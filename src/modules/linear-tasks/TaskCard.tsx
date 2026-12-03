import { Badge } from '@/shared/ui';
import type { LinearIssue } from '@/shared/types';
import { PriorityIcon } from '@/modules/linear-tasks/utils/priority';

/** Used by task cards and list rows to identify the assigned person. */
export function AssigneeAvatar({ assignee }: { assignee: LinearIssue['assignee'] }) {
  if (!assignee) return null;
  return assignee.avatarUrl ? (
    <img
      className="size-6 shrink-0 rounded-full"
      src={assignee.avatarUrl}
      alt={assignee.name}
      title={assignee.name}
    />
  ) : (
    <span
      title={assignee.name}
      aria-label={assignee.name}
      className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-semibold text-muted-foreground"
    >
      {assignee.name
        .split(/\s+/)
        .map((word) => word[0])
        .slice(0, 2)
        .join('')
        .toUpperCase()}
    </span>
  );
}

/** Used by TaskBoardContent to show one Linear issue in board view. */
export default function TaskCard({ issue, onClick }: { issue: LinearIssue; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full rounded-lg border border-border bg-card p-3 text-left transition-colors hover:border-primary/40 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="font-mono text-xs text-muted-foreground">{issue.identifier}</span>
      <h3 className="mt-2 line-clamp-2 min-h-10 text-sm font-medium text-foreground">
        {issue.title}
      </h3>
      <div className="mt-3 flex items-center gap-1.5">
        <PriorityIcon priority={issue.priority} />
        <span className="flex min-w-0 flex-1 gap-1 overflow-hidden">
          {issue.labels.slice(0, 3).map((label) => (
            <Badge
              key={label.id}
              variant="secondary"
              className="max-w-20 truncate px-1.5 py-0 text-[10px]"
            >
              {label.name}
            </Badge>
          ))}
          {issue.labels.length > 3 && (
            <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
              +{issue.labels.length - 3}
            </Badge>
          )}
        </span>
        <AssigneeAvatar assignee={issue.assignee} />
      </div>
    </button>
  );
}
