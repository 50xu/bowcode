import { List, Play, Target } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLinearTasks } from '@/modules/linear-tasks/context/LinearTasksContext';
import { useTasksSettings } from '@/modules/linear-tasks/context/TasksSettingsContext';
import { Button } from '@/shared/ui';
import { AssigneeAvatar } from '@/modules/linear-tasks/TaskCard';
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
    <div className={`mb-4 rounded-lg border border-border bg-card p-3  ${className}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center gap-2">
            <div className="flex h-5 w-5 items-center justify-center rounded-full bg-muted">
              <Target className="h-3 w-3 text-primary" />
            </div>
            <span className="text-xs font-medium text-muted-foreground">{issue.identifier}</span>
          </div>
          <p className="line-clamp-1 text-sm font-medium text-foreground">{issue.title}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <AssigneeAvatar assignee={issue.assignee} />
          <Button
            size="sm"
            onClick={() =>
              onStartTask?.(
                t('banner.startPrompt', {
                  identifier: issue.identifier,
                  title: issue.title,
                  url: issue.url,
                }),
              )
            }
          >
            <Play className="h-3 w-3" />
            {t('banner.start')}
          </Button>
          {onShowAllTasks && (
            <Button
              variant="outline"
              size="sm"
              onClick={onShowAllTasks}
              title={t('banner.showTasks')}
            >
              <List className="h-3 w-3" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
