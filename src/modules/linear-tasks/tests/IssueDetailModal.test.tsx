import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import '@/modules/i18n';
import type { LinearIssue, LinearWorkflowState } from '@/shared/types';
import IssueDetailModal from '@/modules/linear-tasks/modals/IssueDetailModal';

const updateIssue = vi.fn(async () => {});
vi.mock('@/modules/linear-tasks/context/LinearTasksContext', () => ({
  useLinearTasks: () => ({ updateIssue }),
}));
const state: LinearWorkflowState = {
  id: 'todo',
  name: 'Todo',
  type: 'unstarted',
  color: '#000',
  position: 0,
};
const issue: LinearIssue = {
  id: '1',
  identifier: 'ENG-1',
  title: 'Task',
  description: '**Description body**',
  url: 'https://linear.app/issue/ENG-1',
  priority: 0,
  priorityLabel: 'No priority',
  estimate: null,
  state,
  assignee: { id: 'person', name: 'Alice Smith', avatarUrl: null },
  labels: [],
  parentId: null,
  children: [],
  dueDate: null,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
  sortOrder: 0,
};
function show(
  members: Array<{ id: string; name: string; displayName: string; avatarUrl: string | null }> = [],
) {
  return render(
    <IssueDetailModal
      issue={issue}
      issues={[issue]}
      states={[state]}
      members={members}
      onClose={vi.fn()}
      onSelect={vi.fn()}
    />,
  );
}
beforeEach(() => updateIssue.mockClear());
test('renders description once and edits, cancels, and saves explicitly', async () => {
  show();
  expect(screen.getAllByText('Description body')).toHaveLength(1);
  fireEvent.click(screen.getByText('Description body'));
  const editor = screen.getByRole('textbox', { name: '' });
  fireEvent.change(editor, { target: { value: 'Changed body' } });
  fireEvent.keyDown(editor, { key: 'Escape' });
  expect(screen.getAllByText('Description body')).toHaveLength(1);
  fireEvent.click(screen.getByText('Description body'));
  fireEvent.change(screen.getByRole('textbox', { name: '' }), {
    target: { value: 'Changed body' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(updateIssue).toHaveBeenCalledWith('1', { description: 'Changed body' }),
  );
});
test('keeps the current assignee in choices when members have not loaded', () => {
  show([]);
  expect(screen.getByRole('option', { name: 'Alice Smith' })).toBeDefined();
});
test('Escape reverts the inline title without closing the issue', () => {
  show();
  const title = screen.getByRole('textbox', { name: 'Title' });
  fireEvent.focus(title);
  fireEvent.change(title, { target: { value: 'Draft title' } });
  fireEvent.keyDown(title, { key: 'Escape' });
  expect(title).toHaveProperty('value', 'Task');
  expect(screen.getByRole('dialog')).toBeDefined();
  expect(updateIssue).not.toHaveBeenCalled();
});
