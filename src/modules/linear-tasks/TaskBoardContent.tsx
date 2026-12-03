import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button } from '@/shared/ui';
import type { LinearIssue, LinearWorkflowState } from '@/shared/types';
import TaskCard, { AssigneeAvatar } from '@/modules/linear-tasks/TaskCard';
import { PriorityIcon } from '@/modules/linear-tasks/utils/priority';

type Props = {
  issues: LinearIssue[];
  states: LinearWorkflowState[];
  view: 'kanban' | 'list';
  onSelect: (issue: LinearIssue) => void;
};
const collapsedByDefault = ['completed', 'canceled', 'duplicate'];
function relativeDate(value: string, locale: string) {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(value)) / 60_000));
  const [amount, unit] =
    minutes < 60
      ? [minutes, 'minute']
      : minutes < 1440
        ? [Math.round(minutes / 60), 'hour']
        : [Math.round(minutes / 1440), 'day'];
  return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(
    -amount,
    unit as Intl.RelativeTimeFormatUnit,
  );
}

/** Used by TaskBoard to arrange filtered Linear issues in workflow columns or a list. */
export default function TaskBoardContent({ issues, states, view, onSelect }: Props) {
  const { t, i18n } = useTranslation('tasks');
  // Column collapse choices survive board visits in this browser.
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('linear-collapsed-columns') ?? '{}');
    } catch {
      return {};
    }
  });
  const toggle = (id: string, isCollapsed: boolean) => {
    const next = { ...expanded, [id]: isCollapsed };
    setExpanded(next);
    try {
      localStorage.setItem('linear-collapsed-columns', JSON.stringify(next));
    } catch {
      /* Storage may be disabled. */
    }
  };
  if (issues.length === 0)
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        {t('board.noMatches')} · {t('board.adjustFilters')}
      </p>
    );
  if (view === 'list')
    return (
      <div className="min-h-0 overflow-y-auto rounded-lg border border-border bg-card">
        {states.map((state) => {
          const rows = issues.filter((issue) => issue.state.id === state.id);
          if (!rows.length) return null;
          return (
            <section key={state.id}>
              <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-muted px-3 py-2 text-sm font-medium">
                <span className="size-2 rounded-full" style={{ backgroundColor: state.color }} />
                {state.name}
                <Badge variant="secondary" className="ml-auto">
                  {rows.length}
                </Badge>
              </div>
              {rows.map((issue) => (
                <Button
                  key={issue.id}
                  variant="ghost"
                  onClick={() => onSelect(issue)}
                  className="flex h-auto w-full justify-start gap-3 rounded-none border-b border-border px-3 py-2 text-left font-normal last:border-0"
                >
                  <PriorityIcon priority={issue.priority} />
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">
                    {issue.identifier}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{issue.title}</span>
                  <span className="hidden gap-1 md:flex">
                    {issue.labels.slice(0, 2).map((label) => (
                      <Badge key={label.id} variant="secondary">
                        {label.name}
                      </Badge>
                    ))}
                  </span>
                  <AssigneeAvatar assignee={issue.assignee} />
                  <span className="hidden w-20 text-right text-xs text-muted-foreground sm:block">
                    {relativeDate(issue.updatedAt, i18n.language)}
                  </span>
                </Button>
              ))}
            </section>
          );
        })}
      </div>
    );
  return (
    <div className="flex min-h-0 gap-3 overflow-x-auto pb-4">
      {states.map((state) => {
        const columnIssues = issues.filter((issue) => issue.state.id === state.id);
        const collapsed = expanded[state.id] ?? collapsedByDefault.includes(state.type);
        if (collapsed)
          return (
            <Button
              key={state.id}
              variant="outline"
              onClick={() => toggle(state.id, false)}
              aria-label={`${state.name} ${columnIssues.length}`}
              className="h-auto w-10 shrink-0 flex-col justify-start gap-3 px-2 py-3"
            >
              <span className="size-2 rounded-full" style={{ backgroundColor: state.color }} />
              <span className="text-xs [writing-mode:vertical-rl]">
                {state.name} · {columnIssues.length}
              </span>
            </Button>
          );
        return (
          <section
            key={state.id}
            className="w-72 shrink-0 rounded-lg border border-border bg-muted/40"
          >
            <div className="flex items-center gap-2 border-b border-border px-3 py-2 text-sm font-medium">
              <span className="size-2 rounded-full" style={{ backgroundColor: state.color }} />
              {state.name}
              <span className="text-xs text-muted-foreground">{columnIssues.length}</span>
              {collapsedByDefault.includes(state.type) && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto h-6 px-1"
                  onClick={() => toggle(state.id, true)}
                  aria-label={t('board.collapse')}
                >
                  −
                </Button>
              )}
            </div>
            <div className="max-h-[calc(100vh-300px)] space-y-2 overflow-y-auto p-2">
              {columnIssues.length ? (
                columnIssues.map((issue) => (
                  <TaskCard key={issue.id} issue={issue} onClick={() => onSelect(issue)} />
                ))
              ) : (
                <p className="px-1 py-3 text-xs text-muted-foreground">
                  {t('board.noIssuesInState')}
                </p>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
