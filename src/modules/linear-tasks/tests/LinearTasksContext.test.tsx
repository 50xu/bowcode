import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { LinearIssue, Project } from '@/shared/types';
import {
  LinearTasksProvider,
  useLinearTasks,
} from '@/modules/linear-tasks/context/LinearTasksContext';

const { link, issues, states, members, updateIssue } = vi.hoisted(() => ({
  link: vi.fn(),
  issues: vi.fn(),
  states: vi.fn(),
  members: vi.fn(),
  updateIssue: vi.fn(),
}));
vi.mock('@/shared/api', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  api: { linear: { link, issues, states, members, updateIssue } },
}));
vi.mock('@/modules/linear-tasks/context/TasksSettingsContext', () => ({
  useTasksSettings: () => ({ isProviderEnabled: () => true }),
}));
const issue = {
  id: 'i',
  identifier: 'ENG-1',
  title: 'Original',
  description: null,
  priority: 0,
  priorityLabel: 'No priority',
  state: { id: 's', name: 'Todo', type: 'unstarted', color: '#aaa', position: 0 },
  assignee: null,
  labels: [],
  parentId: null,
  children: [],
  url: '',
  estimate: null,
  dueDate: null,
  createdAt: '',
  updatedAt: '',
  sortOrder: 0,
} as LinearIssue;
const wrapper = ({ children }: { children: ReactNode }) => (
  <LinearTasksProvider>{children}</LinearTasksProvider>
);
beforeEach(() => {
  vi.clearAllMocks();
  link.mockResolvedValue(
    Response.json({
      projectId: 'p',
      teamId: 't',
      teamKey: 'ENG',
      teamName: 'Engineering',
      linearProjectId: null,
      linearProjectName: null,
      updatedAt: '',
    }),
  );
  issues.mockResolvedValue(Response.json([issue]));
  states.mockResolvedValue(Response.json([issue.state]));
  members.mockResolvedValue(Response.json([]));
});
test('background refresh preserves existing board and never starts initial loading', async () => {
  const { result } = renderHook(() => useLinearTasks(), { wrapper });
  act(() => result.current.setCurrentProject({ projectId: 'p' } as Project));
  await waitFor(() => expect(result.current.issues).toHaveLength(1));
  let finish!: (value: Response) => void;
  issues.mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      finish = resolve;
    }),
  );
  let pending!: Promise<void>;
  act(() => {
    pending = result.current.refreshIssues();
  });
  expect(result.current.initialLoading).toBe(false);
  expect(result.current.refreshing).toBe(true);
  expect(result.current.issues).toHaveLength(1);
  await act(async () => {
    finish(Response.json([issue]));
    await pending;
  });
  expect(result.current.refreshing).toBe(false);
});
test('optimistic update appears immediately and rolls back on API failure', async () => {
  const { result } = renderHook(() => useLinearTasks(), { wrapper });
  act(() => result.current.setCurrentProject({ projectId: 'p' } as Project));
  await waitFor(() => expect(result.current.issues).toHaveLength(1));
  let reject!: (reason: Error) => void;
  updateIssue.mockReturnValueOnce(
    new Promise<Response>((_resolve, fail) => {
      reject = fail;
    }),
  );
  let pending!: Promise<void>;
  act(() => {
    pending = result.current.updateIssue('i', { title: 'Optimistic' });
  });
  expect(result.current.issues[0].title).toBe('Optimistic');
  await act(async () => {
    reject(new Error('No access'));
    await expect(pending).rejects.toThrow('No access');
  });
  expect(result.current.issues[0].title).toBe('Original');
  expect(result.current.error).toContain('No access');
});
