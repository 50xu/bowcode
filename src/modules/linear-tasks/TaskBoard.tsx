import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/shared/ui';
import { useTranslation } from 'react-i18next';
import { PRDEditor } from '@/modules/prd-editor';
import type { LinearIssue } from '@/shared/types';
import { useLinearTasks } from '@/modules/linear-tasks/context/LinearTasksContext';
import { useTasksSettings } from '@/modules/linear-tasks/context/TasksSettingsContext';
import { orderedStates } from '@/modules/linear-tasks/utils/taskKanban';
import { priorityOrder } from '@/modules/linear-tasks/utils/priority';
import TaskBoardToolbar from '@/modules/linear-tasks/TaskBoardToolbar';
import TaskBoardContent from '@/modules/linear-tasks/TaskBoardContent';
import TaskEmptyState from '@/modules/linear-tasks/TaskEmptyState';
import CreateIssueModal from '@/modules/linear-tasks/modals/CreateIssueModal';
import IssueDetailModal from '@/modules/linear-tasks/modals/IssueDetailModal';
import LinkProjectModal from '@/modules/linear-tasks/modals/LinkProjectModal';

/** Used by project-workspace to show the current project's Linear issue board. */
export function TaskBoard({
  isVisible,
  onOpenSettings,
}: {
  isVisible: boolean;
  onOpenSettings?: () => void;
}) {
  const { t } = useTranslation('tasks');
  const {
    currentProject,
    link,
    issues,
    states,
    members,
    initialLoading,
    refreshing,
    error,
    metadataError,
    refreshLink,
    loadTeams,
  } = useLinearTasks();
  const { status, isProviderEnabled } = useTasksSettings();
  // Search text narrows issues by identifier or title.
  const [search, setSearch] = useState('');
  // Users can choose workflow columns or a compact list.
  const [view, setView] = useState<'kanban' | 'list'>('kanban');
  // Filters stay collapsed until requested.
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Workflow selection narrows the board to one state.
  const [stateFilter, setStateFilter] = useState('');
  // Priority selection narrows the board to one value.
  const [priorityFilter, setPriorityFilter] = useState('');
  // Assignee selection narrows the board to one person.
  const [assigneeFilter, setAssigneeFilter] = useState('');
  // Sort order controls the filtered issue order.
  const [sort, setSort] = useState<'updated' | 'priority' | 'title'>('updated');
  // The selected issue opens the detail dialog.
  const [selected, setSelected] = useState<LinearIssue | null>(null);
  // Dialog flags keep independent project linking, creation, and PRD flows.
  const [linking, setLinking] = useState(false);
  const [creating, setCreating] = useState(false);
  const [writingPrd, setWritingPrd] = useState(false);
  useEffect(() => {
    if (isVisible && status?.connected) void loadTeams();
  }, [isVisible, status?.connected, loadTeams]);
  useEffect(() => {
    if (!currentProject) return;
    try {
      const saved = JSON.parse(
        localStorage.getItem(`linear-board:${currentProject.projectId}`) ?? '{}',
      );
      setView(saved.view === 'list' ? 'list' : 'kanban');
      setStateFilter(saved.stateFilter ?? '');
      setPriorityFilter(saved.priorityFilter ?? '');
      setAssigneeFilter(saved.assigneeFilter ?? '');
      setSort(saved.sort ?? 'updated');
    } catch {
      /* Storage may be disabled. */
    }
  }, [currentProject?.projectId]);
  useEffect(() => {
    if (!currentProject) return;
    try {
      localStorage.setItem(
        `linear-board:${currentProject.projectId}`,
        JSON.stringify({ view, stateFilter, priorityFilter, assigneeFilter, sort }),
      );
    } catch {
      /* Storage may be disabled. */
    }
  }, [currentProject?.projectId, view, stateFilter, priorityFilter, assigneeFilter, sort]);
  const columns = useMemo(() => orderedStates(states), [states]);
  const shown = useMemo(
    () =>
      issues
        .filter(
          (issue) =>
            (!search ||
              `${issue.identifier} ${issue.title}`.toLowerCase().includes(search.toLowerCase())) &&
            (!stateFilter || issue.state.id === stateFilter) &&
            (!priorityFilter || issue.priority === Number(priorityFilter)) &&
            (!assigneeFilter || issue.assignee?.id === assigneeFilter),
        )
        .sort((first, second) => {
          if (sort === 'priority')
            return priorityOrder(first.priority) - priorityOrder(second.priority);
          if (sort === 'title') return first.title.localeCompare(second.title);
          return second.updatedAt.localeCompare(first.updatedAt);
        }),
    [issues, search, stateFilter, priorityFilter, assigneeFilter, sort],
  );
  const activeIssue = selected
    ? (issues.find((issue) => issue.id === selected.id) ?? selected)
    : null;

  if (!isVisible || !currentProject) return null;
  if (!isProviderEnabled('linear')) {
    return <TaskEmptyState reason="disabled" onOpenSettings={onOpenSettings} />;
  }
  if (!status?.configured) {
    return <TaskEmptyState reason="notConfigured" onOpenSettings={onOpenSettings} />;
  }
  if (status.needsReconnect) return <TaskEmptyState reason="needsReconnect" />;
  if (!status.connected) return <TaskEmptyState reason="notConnected" />;
  if (!link) {
    return (
      <>
        <TaskEmptyState reason="notLinked" onLink={() => setLinking(true)} />
        {linking && (
          <LinkProjectModal
            projectId={currentProject.projectId}
            onClose={() => setLinking(false)}
            onLinked={refreshLink}
          />
        )}
      </>
    );
  }
  return (
    <div data-linear-board="visible" className="flex h-full flex-col space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
        <span>
          {link.teamKey}
          {link.linearProjectName ? ` · ${link.linearProjectName}` : ''}
        </span>
        <Button variant="ghost" size="sm" onClick={() => setLinking(true)}>
          {t('link.change')}
        </Button>
        {refreshing && (
          <Loader2
            aria-label={t('board.refreshing')}
            className="size-4 animate-spin text-muted-foreground"
          />
        )}
      </div>
      <TaskBoardToolbar
        search={search}
        setSearch={setSearch}
        view={view}
        setView={setView}
        filtersOpen={filtersOpen}
        setFiltersOpen={setFiltersOpen}
        stateFilter={stateFilter}
        setStateFilter={setStateFilter}
        priorityFilter={priorityFilter}
        setPriorityFilter={setPriorityFilter}
        assigneeFilter={assigneeFilter}
        setAssigneeFilter={setAssigneeFilter}
        sort={sort}
        setSort={setSort}
        states={columns}
        issues={issues}
        onCreate={() => setCreating(true)}
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {metadataError && (
        <p role="alert" className="text-sm text-destructive">
          {metadataError}
        </p>
      )}
      {initialLoading && (
        <div className="flex gap-3 overflow-hidden" aria-label={t('board.loading')}>
          {[0, 1, 2].map((column) => (
            <div
              key={column}
              className="w-72 shrink-0 space-y-3 rounded-lg border border-border bg-muted/40 p-3"
            >
              <div className="h-4 w-24 animate-pulse rounded bg-muted" />
              {[0, 1, 2].map((card) => (
                <div key={card} className="h-28 animate-pulse rounded-lg bg-card" />
              ))}
            </div>
          ))}
        </div>
      )}
      {!initialLoading && issues.length === 0 ? (
        <TaskEmptyState
          reason="noIssues"
          onCreate={() => setCreating(true)}
          onWritePrd={() => setWritingPrd(true)}
        />
      ) : (
        !initialLoading && (
          <TaskBoardContent issues={shown} states={columns} view={view} onSelect={setSelected} />
        )
      )}
      {linking && (
        <LinkProjectModal
          projectId={currentProject.projectId}
          onClose={() => setLinking(false)}
          onLinked={refreshLink}
        />
      )}
      {creating && <CreateIssueModal states={columns} onClose={() => setCreating(false)} />}
      {activeIssue && (
        <IssueDetailModal
          issue={activeIssue}
          issues={issues}
          states={columns}
          members={members}
          onClose={() => setSelected(null)}
          onSelect={setSelected}
          missing={!issues.some((issue) => issue.id === activeIssue.id)}
          userName={status.userName}
          projectName={link.linearProjectName}
        />
      )}
      {writingPrd && (
        <PRDEditor project={currentProject} isNewFile onClose={() => setWritingPrd(false)} />
      )}
    </div>
  );
}
