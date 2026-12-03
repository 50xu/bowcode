import { render, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import '@/modules/i18n';
import LinkProjectModal from '@/modules/linear-tasks/modals/LinkProjectModal';
const { projects } = vi.hoisted(() => ({ projects: vi.fn(async () => Response.json([])) }));
vi.mock('@/shared/api', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  api: { linear: { projects } },
}));
let teams: Array<{ id: string; key: string; name: string }> = [];
let teamsLoading = true;
vi.mock('@/modules/linear-tasks/context/LinearTasksContext', () => ({
  useLinearTasks: () => ({ link: null, teams, teamsLoading, teamsError: null, loadTeams: vi.fn() }),
}));
test('shows loading teams then preselects a sole team', async () => {
  const props = { projectId: 'p', onClose: vi.fn(), onLinked: vi.fn(async () => {}) };
  const view = render(<LinkProjectModal {...props} />);
  expect(screen.getByRole('option', { name: 'Loading teams…' })).toBeDefined();
  teamsLoading = false;
  teams = [{ id: 't', key: 'ENG', name: 'Engineering' }];
  view.rerender(<LinkProjectModal {...props} />);
  await waitFor(() =>
    expect((screen.getByRole('combobox', { name: 'Team' }) as HTMLSelectElement).value).toBe('t'),
  );
});
