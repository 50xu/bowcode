import { Flag } from "lucide-react";
import type { LinearIssue } from "@/shared/types";

/** Used by TaskBoardContent to show one Linear issue in board and list views. */
export default function TaskCard({
  issue,
  onClick,
}: {
  issue: LinearIssue;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full space-y-3 rounded-lg border border-gray-200 bg-white p-3 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md dark:border-gray-700 dark:bg-gray-800 dark:hover:border-blue-600"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="rounded bg-gray-100 px-2 py-0.5 font-mono text-xs text-gray-500 dark:bg-gray-700 dark:text-gray-400">
            {issue.identifier}
          </span>
          <h3 className="mt-2 line-clamp-2 text-sm font-medium text-gray-900 dark:text-white">
            {issue.title}
          </h3>
        </div>
        <span
          title={issue.priorityLabel}
          aria-label={issue.priorityLabel}
          className="flex items-center gap-1 text-xs text-gray-500"
        >
          <Flag className="h-4 w-4" />
          {issue.priorityLabel}
        </span>
      </div>
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1">
          {issue.labels.map((label) => (
            <span
              key={label.id}
              className="rounded px-1.5 py-0.5 text-xs text-gray-900"
              style={{ backgroundColor: label.color }}
            >
              {label.name}
            </span>
          ))}
        </div>
        {issue.assignee?.avatarUrl && (
          <img
            className="h-6 w-6 rounded-full"
            src={issue.assignee.avatarUrl}
            alt={issue.assignee.name}
          />
        )}
      </div>
    </button>
  );
}
