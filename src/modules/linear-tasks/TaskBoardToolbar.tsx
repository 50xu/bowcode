import { Columns, Filter, List, Plus, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { LinearIssue, LinearWorkflowState } from '@/shared/types';

type Props = {
  search: string;
  setSearch: (value: string) => void;
  view: 'kanban' | 'list';
  setView: (value: 'kanban' | 'list') => void;
  filtersOpen: boolean;
  setFiltersOpen: (value: boolean) => void;
  stateFilter: string;
  setStateFilter: (value: string) => void;
  priorityFilter: string;
  setPriorityFilter: (value: string) => void;
  assigneeFilter: string;
  setAssigneeFilter: (value: string) => void;
  sort: 'updated' | 'priority' | 'title';
  setSort: (value: 'updated' | 'priority' | 'title') => void;
  states: LinearWorkflowState[];
  issues: LinearIssue[];
  onCreate: () => void;
};

/** Used by TaskBoard for search, view, filter, sort, and create controls. */
export default function TaskBoardToolbar(props: Props) {
  const { t } = useTranslation('tasks');
  const assignees = Array.from(
    new Map(
      props.issues
        .filter((issue) => issue.assignee)
        .map((issue) => [issue.assignee!.id, issue.assignee!]),
    ).values(),
  );
  const inputClass =
    'rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-white';
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative max-w-md flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            value={props.search}
            onChange={(event) => props.setSearch(event.target.value)}
            placeholder={t('board.search')}
            aria-label={t('board.search')}
            className={`${inputClass} w-full pl-10`}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg bg-gray-100 p-1 dark:bg-gray-800">
            {(['kanban', 'list'] as const).map((view) => (
              <button
                key={view}
                type="button"
                onClick={() => props.setView(view)}
                title={t(`board.${view}`)}
                aria-label={t(`board.${view}`)}
                className={`rounded-md p-2 ${props.view === view ? 'bg-white text-gray-900 shadow-xs dark:bg-gray-700 dark:text-white' : 'text-gray-500 dark:text-gray-400'}`}
              >
                {view === 'kanban' ? (
                  <Columns className="h-4 w-4" />
                ) : (
                  <List className="h-4 w-4" />
                )}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => props.setFiltersOpen(!props.filtersOpen)}
            className="flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800"
          >
            <Filter className="h-4 w-4" />
            {t('board.filters')}
          </button>
          <button
            type="button"
            onClick={props.onCreate}
            className="flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            {t('board.createIssue')}
          </button>
        </div>
      </div>
      {props.filtersOpen && (
        <div className="flex flex-wrap gap-2 rounded-xl border border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-900">
          <select
            aria-label={t('board.state')}
            className={inputClass}
            value={props.stateFilter}
            onChange={(event) => props.setStateFilter(event.target.value)}
          >
            <option value="">{t('board.allStates')}</option>
            {props.states.map((state) => (
              <option key={state.id} value={state.id}>
                {state.name}
              </option>
            ))}
          </select>
          <select
            aria-label={t('board.priority')}
            className={inputClass}
            value={props.priorityFilter}
            onChange={(event) => props.setPriorityFilter(event.target.value)}
          >
            <option value="">{t('board.allPriorities')}</option>
            {[0, 1, 2, 3, 4].map((priority) => (
              <option key={priority} value={priority}>
                {t('board.priorityValue', { priority })}
              </option>
            ))}
          </select>
          <select
            aria-label={t('board.assignee')}
            className={inputClass}
            value={props.assigneeFilter}
            onChange={(event) => props.setAssigneeFilter(event.target.value)}
          >
            <option value="">{t('board.allAssignees')}</option>
            {assignees.map((assignee) => (
              <option key={assignee.id} value={assignee.id}>
                {assignee.name}
              </option>
            ))}
          </select>
          <select
            aria-label={t('board.sort')}
            className={inputClass}
            value={props.sort}
            onChange={(event) =>
              props.setSort(event.target.value as Props['sort'])
            }
          >
            <option value="updated">{t('board.recentlyUpdated')}</option>
            <option value="priority">{t('board.priority')}</option>
            <option value="title">{t('board.title')}</option>
          </select>
        </div>
      )}
    </div>
  );
}
