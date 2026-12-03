import { Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { LinearIssue, LinearWorkflowState } from '@/shared/types';
import TaskCard from '@/modules/linear-tasks/TaskCard';

type Props = {
  issues: LinearIssue[];
  states: LinearWorkflowState[];
  view: 'kanban' | 'list';
  onSelect: (issue: LinearIssue) => void;
};

/** Used by TaskBoard to arrange filtered Linear issues in workflow columns or a list. */
export default function TaskBoardContent({
  issues,
  states,
  view,
  onSelect,
}: Props) {
  const { t } = useTranslation('tasks');
  if (issues.length === 0) {
    return (
      <div className="py-12 text-center text-gray-500 dark:text-gray-400">
        <Search className="mx-auto mb-4 h-12 w-12 opacity-50" />
        <h3 className="mb-2 text-lg font-medium">{t('board.noMatches')}</h3>
        <p className="text-sm">{t('board.adjustFilters')}</p>
      </div>
    );
  }
  if (view === 'list') {
    return (
      <div className="space-y-4">
        {issues.map((issue) => (
          <TaskCard
            key={issue.id}
            issue={issue}
            onClick={() => onSelect(issue)}
          />
        ))}
      </div>
    );
  }
  return (
    <div className="flex min-h-0 gap-4 overflow-x-auto pb-4">
      {states.map((state) => {
        const columnIssues = issues.filter(
          (issue) => issue.state.id === state.id,
        );
        return (
          <section
            key={state.id}
            className="min-w-64 flex-1 rounded-xl border border-gray-200 bg-gray-50 shadow-xs dark:border-gray-700 dark:bg-gray-900/50"
          >
            <div className="flex items-center justify-between rounded-t-xl border-b border-gray-200 px-4 py-3 dark:border-gray-700">
              <h3
                className="text-sm font-semibold"
                style={{ color: state.color }}
              >
                {state.name}
              </h3>
              <span className="rounded-full bg-white/60 px-2 py-1 text-xs dark:bg-black/20">
                {columnIssues.length}
              </span>
            </div>
            <div className="max-h-[calc(100vh-300px)] min-h-[200px] space-y-3 overflow-y-auto p-3">
              {columnIssues.length === 0 ? (
                <p className="py-8 text-center text-xs text-gray-400">
                  {t('board.noIssuesInState')}
                </p>
              ) : (
                columnIssues.map((issue) => (
                  <TaskCard
                    key={issue.id}
                    issue={issue}
                    onClick={() => onSelect(issue)}
                  />
                ))
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
