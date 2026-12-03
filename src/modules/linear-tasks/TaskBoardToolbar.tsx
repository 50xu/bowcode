import { Columns, Filter, List, Plus, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Input, Select } from '@/shared/ui';
import type { LinearIssue, LinearWorkflowState } from '@/shared/types';
import { PRIORITIES, PriorityIcon } from '@/modules/linear-tasks/utils/priority';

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
  const activeCount = [props.stateFilter, props.priorityFilter, props.assigneeFilter].filter(
    Boolean,
  ).length;
  const assignees = Array.from(
    new Map(
      props.issues
        .filter((issue) => issue.assignee)
        .map((issue) => [issue.assignee!.id, issue.assignee!]),
    ).values(),
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-44 flex-1 sm:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
          <Input
            value={props.search}
            onChange={(event) => props.setSearch(event.target.value)}
            placeholder={t('board.search')}
            aria-label={t('board.search')}
            className="pl-9"
          />
        </div>
        <div className="flex rounded-md bg-muted p-0.5">
          <Button
            size="sm"
            variant={props.view === 'kanban' ? 'secondary' : 'ghost'}
            onClick={() => props.setView('kanban')}
            aria-label={t('board.kanban')}
            title={t('board.kanban')}
            className="h-8 px-2"
          >
            <Columns />
          </Button>
          <Button
            size="sm"
            variant={props.view === 'list' ? 'secondary' : 'ghost'}
            onClick={() => props.setView('list')}
            aria-label={t('board.list')}
            title={t('board.list')}
            className="h-8 px-2"
          >
            <List />
          </Button>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => props.setFiltersOpen(!props.filtersOpen)}
        >
          <Filter />
          {t('board.filters')}
          {activeCount > 0 && <Badge variant="secondary">{activeCount}</Badge>}
        </Button>
        <Button size="sm" onClick={props.onCreate}>
          <Plus />
          {t('board.createIssue')}
        </Button>
      </div>
      {props.filtersOpen && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-3">
          <Select
            className="min-w-32 flex-1"
            aria-label={t('board.state')}
            value={props.stateFilter}
            onChange={(event) => props.setStateFilter(event.target.value)}
          >
            <option value="">{t('board.allStates')}</option>
            {props.states.map((state) => (
              <option key={state.id} value={state.id}>
                {state.name}
              </option>
            ))}
          </Select>
          <span className="flex min-w-32 flex-1 items-center gap-2">
            <PriorityIcon priority={Number(props.priorityFilter)} />
            <Select
              aria-label={t('board.priority')}
              value={props.priorityFilter}
              onChange={(event) => props.setPriorityFilter(event.target.value)}
            >
              <option value="">{t('board.allPriorities')}</option>
              {PRIORITIES.map((value) => (
                <option key={value} value={value}>
                  {t(`priority.${value}`)}
                </option>
              ))}
            </Select>
          </span>
          <Select
            className="min-w-32 flex-1"
            aria-label={t('board.assignee')}
            value={props.assigneeFilter}
            onChange={(event) => props.setAssigneeFilter(event.target.value)}
          >
            <option value="">{t('board.allAssignees')}</option>
            {assignees.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </Select>
          <Select
            className="min-w-32 flex-1"
            aria-label={t('board.sort')}
            value={props.sort}
            onChange={(event) => props.setSort(event.target.value as Props['sort'])}
          >
            <option value="updated">{t('board.recentlyUpdated')}</option>
            <option value="priority">{t('board.priority')}</option>
            <option value="title">{t('board.title')}</option>
          </Select>
          {activeCount > 0 && (
            <Button
              variant="link"
              size="sm"
              onClick={() => {
                props.setStateFilter('');
                props.setPriorityFilter('');
                props.setAssigneeFilter('');
              }}
            >
              {t('board.clearFilters')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
