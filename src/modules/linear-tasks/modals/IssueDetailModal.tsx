import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { ExternalLink, Loader2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatApiError } from '@/shared/api';
import { Badge, Button, Dialog, DialogContent, DialogTitle, Input, Select } from '@/shared/ui';
import type { LinearIssue, LinearWorkflowState } from '@/shared/types';
import { useLinearTasks } from '@/modules/linear-tasks/context/LinearTasksContext';
import { AssigneeAvatar } from '@/modules/linear-tasks/TaskCard';
import { PRIORITIES, PriorityIcon } from '@/modules/linear-tasks/utils/priority';

type Member = { id: string; name: string; displayName: string; avatarUrl: string | null };
type Props = {
  issue: LinearIssue;
  issues: LinearIssue[];
  states: LinearWorkflowState[];
  members: Member[];
  onClose: () => void;
  onSelect: (issue: LinearIssue) => void;
  missing?: boolean;
  userName?: string;
  projectName?: string | null;
};
/** Used by TaskBoard to read and edit a selected Linear issue. */
export default function IssueDetailModal({
  issue,
  issues,
  states,
  members,
  onClose,
  onSelect,
  missing = false,
  userName,
  projectName,
}: Props) {
  const { t, i18n } = useTranslation('tasks');
  const { updateIssue } = useLinearTasks();
  // Title and description drafts allow explicit cancel and retry.
  const [title, setTitle] = useState(issue.title);
  const [description, setDescription] = useState(issue.description ?? '');
  const [editingDescription, setEditingDescription] = useState(false);
  // Saving feedback belongs to the field that triggered the request.
  const [savingField, setSavingField] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setTitle(issue.title);
    if (!editingDescription) setDescription(issue.description ?? '');
  }, [issue.id, issue.title, issue.description, editingDescription]);
  useEffect(() => {
    if (editingDescription && descriptionRef.current) {
      const area = descriptionRef.current;
      area.style.height = 'auto';
      area.style.height = `${area.scrollHeight}px`;
    }
  }, [editingDescription, description]);
  const dirty = editingDescription && description !== (issue.description ?? '');
  const close = () => {
    if (!dirty || window.confirm(t('detail.discardChanges'))) onClose();
  };
  async function save(field: string, input: Record<string, unknown>) {
    setSavingField(field);
    setFieldErrors((previous) => ({ ...previous, [field]: '' }));
    try {
      await updateIssue(issue.id, input);
      if (field === 'description') setEditingDescription(false);
    } catch (caught) {
      setFieldErrors((previous) => ({ ...previous, [field]: formatApiError(caught) }));
    } finally {
      setSavingField('');
    }
  }
  const parent = issues.find((item) => item.id === issue.parentId);
  const options = [...members];
  if (issue.assignee && !options.some((member) => member.id === issue.assignee?.id))
    options.push({ ...issue.assignee, displayName: '' });
  const me = options.find((member) => member.name === userName);
  const updated = new Intl.RelativeTimeFormat(i18n.language, { numeric: 'auto' }).format(
    -Math.max(0, Math.round((Date.now() - Date.parse(issue.updatedAt)) / 86400_000)),
    'day',
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        onEscapeKeyDown={(event) => {
          if (editingDescription) {
            event.preventDefault();
            setEditingDescription(false);
            setDescription(issue.description ?? '');
          } else if (event.target === titleRef.current) {
            event.preventDefault();
            setTitle(issue.title);
          }
        }}
        className="left-0 top-0 h-full max-h-screen max-w-none translate-x-0 translate-y-0 overflow-y-auto rounded-none p-0 sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[90vh] sm:max-w-4xl sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl"
      >
        <DialogTitle>
          {issue.identifier} {issue.title}
        </DialogTitle>
        <header className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3">
          <Badge variant="outline" className="font-mono">
            {issue.identifier}
          </Badge>
          <Badge variant="secondary">
            <span
              className="mr-1.5 size-2 rounded-full"
              style={{ backgroundColor: issue.state.color }}
            />
            {issue.state.name}
          </Badge>
          <span className="flex-1" />
          <Button
            variant="outline"
            size="sm"
            onClick={() => window.open(issue.url, '_blank', 'noopener,noreferrer')}
          >
            <ExternalLink />
            {t('board.openInLinear')}
          </Button>
          <Button variant="ghost" size="icon" aria-label={t('common.close')} onClick={close}>
            <X />
          </Button>
        </header>
        <div className="grid md:grid-cols-[minmax(0,1fr)_14rem]">
          <main className="min-w-0 space-y-5 p-5">
            {parent && (
              <Button
                variant="link"
                size="sm"
                onClick={() => onSelect(parent)}
                className="h-auto p-0 text-muted-foreground"
              >
                {t('detail.parentOf', { identifier: parent.identifier, title: parent.title })}
              </Button>
            )}
            {missing && (
              <p className="text-sm text-muted-foreground">{t('detail.noLongerInView')}</p>
            )}
            <div>
              <Input
                ref={titleRef}
                aria-label={t('board.title')}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                onBlur={() => {
                  if (title.trim() && title !== issue.title)
                    void save('title', { title: title.trim() });
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.stopPropagation();
                    setTitle(issue.title);
                  }
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    event.currentTarget.blur();
                  }
                }}
                className="h-auto border-transparent px-1 py-1 text-xl font-semibold shadow-none hover:border-input focus-visible:border-input"
              />
              {savingField === 'title' && <Loader2 className="size-3 animate-spin" />}
              {fieldErrors.title && (
                <p role="alert" className="text-xs text-destructive">
                  {fieldErrors.title}
                </p>
              )}
            </div>
            <section className="group">
              <h3 className="mb-2 text-sm font-medium text-muted-foreground">
                {t('create.description')}
              </h3>
              {editingDescription ? (
                <div className="space-y-2">
                  <textarea
                    ref={descriptionRef}
                    autoFocus
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') {
                        event.stopPropagation();
                        setEditingDescription(false);
                        setDescription(issue.description ?? '');
                      }
                      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                        event.preventDefault();
                        void save('description', { description });
                      }
                    }}
                    className="min-h-32 w-full resize-none rounded-md border border-input bg-background p-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  />
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      disabled={savingField === 'description'}
                      onClick={() => void save('description', { description })}
                    >
                      {savingField === 'description' && <Loader2 className="animate-spin" />}
                      {t('detail.save')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditingDescription(false);
                        setDescription(issue.description ?? '');
                      }}
                    >
                      {t('common.cancel')}
                    </Button>
                  </div>
                </div>
              ) : (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setEditingDescription(true)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') setEditingDescription(true);
                  }}
                  className="min-h-16 cursor-text rounded-md p-1 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                  {issue.description ? (
                    <div className="prose max-w-none text-sm dark:prose-invert">
                      <ReactMarkdown>{issue.description}</ReactMarkdown>
                    </div>
                  ) : (
                    <span className="text-sm text-muted-foreground">
                      {t('detail.addDescription')}
                    </span>
                  )}
                </div>
              )}
              {fieldErrors.description && (
                <p role="alert" className="text-xs text-destructive">
                  {fieldErrors.description}
                </p>
              )}
            </section>
            {issue.children.length > 0 && (
              <section>
                <h3 className="mb-2 text-sm font-medium">{t('detail.subIssues')}</h3>
                <div className="divide-y divide-border rounded-md border border-border">
                  {issue.children.map((id) => {
                    const child = issues.find((item) => item.id === id);
                    return (
                      <Button
                        key={id}
                        variant="ghost"
                        disabled={!child}
                        onClick={() => {
                          if (child) onSelect(child);
                        }}
                        className="h-auto w-full justify-start rounded-none px-3 py-2 text-left"
                      >
                        <span className="font-mono text-xs text-muted-foreground">
                          {child?.identifier ?? id}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{child?.title}</span>
                        {child && (
                          <span
                            className="size-2 rounded-full"
                            style={{ backgroundColor: child.state.color }}
                          />
                        )}
                      </Button>
                    );
                  })}
                </div>
              </section>
            )}
          </main>
          <aside className="space-y-4 border-t border-border bg-muted/20 p-5 md:border-l md:border-t-0">
            <label className="block space-y-1 text-sm">
              {t('board.state')}
              <Select
                value={issue.state.id}
                onChange={(event) => void save('state', { stateId: event.target.value })}
              >
                {states.map((state) => (
                  <option key={state.id} value={state.id}>
                    {state.name}
                  </option>
                ))}
              </Select>
              {savingField === 'state' && <Loader2 className="size-3 animate-spin" />}
              {fieldErrors.state && (
                <span role="alert" className="text-xs text-destructive">
                  {fieldErrors.state}
                </span>
              )}
            </label>
            <label className="block space-y-1 text-sm">
              {t('board.priority')}
              <span className="flex items-center gap-2">
                <PriorityIcon priority={issue.priority} />
                <Select
                  value={issue.priority}
                  onChange={(event) =>
                    void save('priority', { priority: Number(event.target.value) })
                  }
                >
                  {PRIORITIES.map((value) => (
                    <option key={value} value={value}>
                      {t(`priority.${value}`)}
                    </option>
                  ))}
                </Select>
              </span>
              {savingField === 'priority' && <Loader2 className="size-3 animate-spin" />}
              {fieldErrors.priority && (
                <span role="alert" className="text-xs text-destructive">
                  {fieldErrors.priority}
                </span>
              )}
            </label>
            <label className="block space-y-1 text-sm">
              {t('board.assignee')}
              <span className="flex items-center gap-2">
                <AssigneeAvatar assignee={issue.assignee} />
                <Select
                  value={issue.assignee?.id ?? ''}
                  onChange={(event) =>
                    void save('assignee', { assigneeId: event.target.value || null })
                  }
                >
                  <option value="">{t('detail.unassigned')}</option>
                  {me && <option value={me.id}>{t('detail.assignToMe')}</option>}
                  {options.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name}
                      {member.displayName ? ` · ${member.displayName}` : ''}
                    </option>
                  ))}
                </Select>
              </span>
              {savingField === 'assignee' && <Loader2 className="size-3 animate-spin" />}
              {fieldErrors.assignee && (
                <span role="alert" className="text-xs text-destructive">
                  {fieldErrors.assignee}
                </span>
              )}
            </label>
            <div className="space-y-1 text-sm">
              <span className="text-muted-foreground">{t('detail.labels')}</span>
              <div className="flex flex-wrap gap-1">
                {issue.labels.map((label) => (
                  <Badge key={label.id} variant="secondary">
                    {label.name}
                  </Badge>
                ))}
                {!issue.labels.length && (
                  <span className="text-muted-foreground">{t('detail.none')}</span>
                )}
              </div>
            </div>
            <div className="text-sm">
              <span className="text-muted-foreground">{t('link.project')}</span>
              <p>{projectName || t('link.allTeamIssues')}</p>
            </div>
            <div className="text-sm">
              <span className="text-muted-foreground">{t('detail.updated')}</span>
              <p>{updated}</p>
            </div>
          </aside>
        </div>
      </DialogContent>
    </Dialog>
  );
}
