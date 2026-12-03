import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PRDEditor } from '@/modules/prd-editor';
import { api, readApiJson } from '@/shared/api';
import type { LinearIssue } from '@/shared/types';
import { useLinearTasks } from '@/modules/linear-tasks/context/LinearTasksContext';
import { useTasksSettings } from '@/modules/linear-tasks/context/TasksSettingsContext';
import { orderedStates } from '@/modules/linear-tasks/utils/taskKanban';
import TaskBoardToolbar from '@/modules/linear-tasks/TaskBoardToolbar';
import TaskBoardContent from '@/modules/linear-tasks/TaskBoardContent';
import TaskEmptyState from '@/modules/linear-tasks/TaskEmptyState';
import CreateIssueModal from '@/modules/linear-tasks/modals/CreateIssueModal';
import IssueDetailModal from '@/modules/linear-tasks/modals/IssueDetailModal';
import LinkProjectModal from '@/modules/linear-tasks/modals/LinkProjectModal';

type Member = {
  id: string;
  name: string;
  displayName: string;
  avatarUrl: string | null;
};

/** Used by project-workspace to show the current project's Linear issue board. */
export function TaskBoard({
  isVisible,
  onOpenSettings,
}: {
  isVisible: boolean;
  onOpenSettings?: () => void;
}) {
  const { t } = useTranslation('tasks');
  const { currentProject, link, issues, states, loading, error, refreshLink } =
    useLinearTasks();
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
  // Team members fill the issue assignee selector.
  const [members, setMembers] = useState<Member[]>([]);
  useEffect(() => {
    if (!link) return;
    void api.linear
      .members(link.teamId)
      .then((response) => readApiJson<Member[]>(response))
      .then(setMembers)
      .catch(() => setMembers([]));
  }, [link?.teamId]);
  const columns = useMemo(() => orderedStates(states), [states]);
  const shown = useMemo(
    () =>
      issues
        .filter(
          (issue) =>
            (!search ||
              `${issue.identifier} ${issue.title}`
                .toLowerCase()
                .includes(search.toLowerCase())) &&
            (!stateFilter || issue.state.id === stateFilter) &&
            (!priorityFilter || issue.priority === Number(priorityFilter)) &&
            (!assigneeFilter || issue.assignee?.id === assigneeFilter),
        )
        .sort((first, second) => {
          if (sort === 'priority')
            return (first.priority || 5) - (second.priority || 5);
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
    return (
      <TaskEmptyState reason="notConfigured" onOpenSettings={onOpenSettings} />
    );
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
    <div
      data-linear-board="visible"
      className="flex h-full flex-col space-y-4 p-4"
    >
      <div className="text-sm font-semibold text-gray-700 dark:text-gray-300">
        {t('board.teamIssues', { team: link.teamKey })}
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
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {loading && <p className="text-sm text-gray-500">{t('board.loading')}</p>}
      {!loading && issues.length === 0 ? (
        <TaskEmptyState
          reason="noIssues"
          onCreate={() => setCreating(true)}
          onWritePrd={() => setWritingPrd(true)}
        />
      ) : (
        !loading && (
          <TaskBoardContent
            issues={shown}
            states={columns}
            view={view}
            onSelect={setSelected}
          />
        )
      )}
      {creating && (
        <CreateIssueModal states={columns} onClose={() => setCreating(false)} />
      )}
      {activeIssue && (
        <IssueDetailModal
          issue={activeIssue}
          issues={issues}
          states={columns}
          members={members}
          onClose={() => setSelected(null)}
        />
      )}
      {writingPrd && (
        <PRDEditor
          project={currentProject}
          isNewFile
          onClose={() => setWritingPrd(false)}
        />
      )}
    </div>
  );
}
