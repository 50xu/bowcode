import { useState } from 'react';
import type { FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { formatApiError } from '@/shared/api';
import { Button, Dialog, DialogContent, DialogTitle, Input, Select } from '@/shared/ui';
import type { LinearWorkflowState } from '@/shared/types';
import { useLinearTasks } from '@/modules/linear-tasks/context/LinearTasksContext';
import { PRIORITIES, PriorityIcon } from '@/modules/linear-tasks/utils/priority';

type Props = { states: LinearWorkflowState[]; onClose: () => void };
/** Used by TaskBoard to create a Linear issue in the linked team. */
export default function CreateIssueModal({ states, onClose }: Props) {
  const { t } = useTranslation('tasks');
  const { createIssue, members } = useLinearTasks();
  // Form fields stay editable after a failed submission.
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState(0);
  const [stateId, setStateId] = useState(
    () => states.find((state) => state.type === 'unstarted')?.id ?? states[0]?.id ?? '',
  );
  const [assigneeId, setAssigneeId] = useState('');
  // Submission feedback prevents duplicate requests.
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      await createIssue({
        title: title.trim(),
        description,
        priority,
        ...(stateId ? { stateId } : {}),
        ...(assigneeId ? { assigneeId } : {}),
      });
      onClose();
    } catch (caught) {
      setError(formatApiError(caught));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="left-0 top-0 h-full max-h-screen max-w-none translate-x-0 translate-y-0 overflow-y-auto rounded-none p-5 sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[90vh] sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl">
        <DialogTitle className="not-sr-only mb-4 text-lg font-semibold">
          {t('create.title')}
        </DialogTitle>
        <form
          onSubmit={(event) => void submit(event)}
          className="space-y-4"
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void submit(event);
            }
          }}
        >
          <label className="block space-y-1 text-sm">
            {t('board.title')}
            <Input
              required
              autoFocus
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className="block space-y-1 text-sm">
            {t('create.description')}
            <textarea
              className="min-h-28 w-full resize-y rounded-md border border-input bg-background p-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="space-y-1 text-sm">
              {t('board.state')}
              <Select value={stateId} onChange={(event) => setStateId(event.target.value)}>
                {states.map((state) => (
                  <option key={state.id} value={state.id}>
                    {state.name}
                  </option>
                ))}
              </Select>
            </label>
            <label className="space-y-1 text-sm">
              {t('board.priority')}
              <span className="flex items-center gap-2">
                <PriorityIcon priority={priority} />
                <Select
                  value={priority}
                  onChange={(event) => setPriority(Number(event.target.value))}
                >
                  {PRIORITIES.map((value) => (
                    <option key={value} value={value}>
                      {t(`priority.${value}`)}
                    </option>
                  ))}
                </Select>
              </span>
            </label>
            <label className="space-y-1 text-sm">
              {t('board.assignee')}
              <Select value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)}>
                <option value="">{t('detail.unassigned')}</option>
                {members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </Select>
            </label>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={saving || !title.trim()}>
              {t('board.createIssue')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
