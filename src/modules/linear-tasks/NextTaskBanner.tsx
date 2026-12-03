import { List, Play, Target } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLinearTasks } from '@/modules/linear-tasks/context/LinearTasksContext';
import { useTasksSettings } from '@/modules/linear-tasks/context/TasksSettingsContext';
import { selectNextIssue } from '@/modules/linear-tasks/utils/nextIssue';

/** Used by chat to surface the next Linear issue and send its prompt. */
export default function NextTaskBanner({
  onShowAllTasks,
  onStartTask,
  className = '',
}: {
  onShowAllTasks?: (() => void) | null;
  onStartTask?: ((prompt?: string) => void) | null;
  className?: string;
}) {
  const { t } = useTranslation('tasks');
  const { issues, link } = useLinearTasks();
  const { status, isProviderEnabled } = useTasksSettings();
  const issue = selectNextIssue(issues, status?.userName);
  if (!isProviderEnabled('linear') || !link || !issue) return null;
  return (
    <div
      className={`mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900/30 ${className}`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center gap-2">
            <div className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-100 dark:bg-blue-900/50">
              <Target className="h-3 w-3 text-blue-600 dark:text-blue-400" />
            </div>
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
              {issue.identifier}
            </span>
          </div>
          <p className="line-clamp-1 text-sm font-medium text-slate-900 dark:text-slate-100">
            {issue.title}
          </p>
        </div>
        <div className="flex shrink-0 gap-1">
          <button
            onClick={() =>
              onStartTask?.(
                t('banner.startPrompt', {
                  identifier: issue.identifier,
                  title: issue.title,
                  url: issue.url,
                }),
              )
            }
            className="flex items-center gap-1 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
          >
            <Play className="h-3 w-3" />
            {t('banner.start')}
          </button>
          {onShowAllTasks && (
            <button
              onClick={onShowAllTasks}
              title={t('banner.showTasks')}
              className="rounded-md border border-slate-300 px-2 py-1.5 dark:border-slate-600"
            >
              <List className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
