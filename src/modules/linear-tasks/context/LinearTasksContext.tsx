import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { api, readApiJson, formatApiError } from '@/shared/api';
import { useTasksSettings } from '@/modules/linear-tasks/context/TasksSettingsContext';
import type {
  LinearIssue,
  LinearProjectLink,
  LinearWorkflowState,
  Project,
} from '@/shared/types';

type LinearTasksValue = {
  currentProject: Project | null;
  setCurrentProject: (project: Project | null) => void;
  link: LinearProjectLink | null;
  issues: LinearIssue[];
  states: LinearWorkflowState[];
  loading: boolean;
  error: string | null;
  refreshIssues: () => Promise<void>;
  refreshLink: () => Promise<void>;
  createIssue: (input: Record<string, unknown>) => Promise<void>;
  updateIssue: (
    issueId: string,
    input: Record<string, unknown>,
  ) => Promise<void>;
};
const LinearTasksContext = createContext<LinearTasksValue | null>(null);

/** Used by the task board, banner, and workspace to access Linear issues. */
export function useLinearTasks() {
  const context = useContext(LinearTasksContext);
  if (!context) throw new Error('LinearTasksProvider is required');
  return context;
}

/** Mounted by App to hold the current project's Linear issue state. */
export function LinearTasksProvider({ children }: { children: ReactNode }) {
  const { isProviderEnabled } = useTasksSettings();
  const linearEnabled = isProviderEnabled('linear');
  // The selected project drives all link and issue requests.
  const [currentProject, setCurrentProjectState] = useState<Project | null>(
    null,
  );
  // The link controls team-specific workflow and issue requests.
  const [link, setLink] = useState<LinearProjectLink | null>(null);
  // Issues are refreshed on selection, mutation, and the visible board timer.
  const [issues, setIssues] = useState<LinearIssue[]>([]);
  // Workflow states define the board columns.
  const [states, setStates] = useState<LinearWorkflowState[]>([]);
  // Loading and errors give the board useful request feedback.
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const projectIdRef = useRef<string | null>(null);

  const setCurrentProject = useCallback((project: Project | null) => {
    if (projectIdRef.current === (project?.projectId ?? null)) return;
    projectIdRef.current = project?.projectId ?? null;
    setCurrentProjectState(project);
    setLink(null);
    setIssues([]);
    setStates([]);
  }, []);

  const refreshLink = useCallback(async () => {
    if (!currentProject || !linearEnabled) {
      setLink(null);
      return;
    }
    try {
      const response = await api.linear.link(currentProject.projectId);
      setLink(
        response.ok
          ? ((await response.json()) as LinearProjectLink | null)
          : await readApiJson<LinearProjectLink | null>(response),
      );
      setError(null);
    } catch (caught) {
      setError(formatApiError(caught));
    }
  }, [currentProject?.projectId, linearEnabled]);

  const refreshIssues = useCallback(async () => {
    if (!currentProject || !link || !linearEnabled) {
      setIssues([]);
      setStates([]);
      return;
    }
    setLoading(true);
    try {
      const [issueResponse, stateResponse] = await Promise.all([
        api.linear.issues(currentProject.projectId),
        api.linear.states(link.teamId),
      ]);
      // Read both responses so a failed endpoint preserves its server error and code.
      const nextIssues = await readApiJson<LinearIssue[]>(issueResponse);
      const nextStates =
        await readApiJson<LinearWorkflowState[]>(stateResponse);
      setIssues(nextIssues);
      setStates(nextStates);
      setError(null);
    } catch (caught) {
      setError(formatApiError(caught));
    } finally {
      setLoading(false);
    }
  }, [currentProject?.projectId, link?.teamId, linearEnabled]);

  useEffect(() => {
    void refreshLink();
  }, [refreshLink]);
  useEffect(() => {
    void refreshIssues();
  }, [refreshIssues]);
  useEffect(() => {
    if (!currentProject || !link || !linearEnabled) return;
    const interval = window.setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        document.querySelector('[data-linear-board="visible"]')
      ) {
        void refreshIssues();
      }
    }, 60_000);
    return () => window.clearInterval(interval);
  }, [currentProject?.projectId, link?.teamId, linearEnabled, refreshIssues]);

  const createIssue = useCallback(
    async (input: Record<string, unknown>) => {
      if (!currentProject) return;
      await readApiJson(
        await api.linear.createIssue(currentProject.projectId, input),
      );
      await refreshIssues();
    },
    [currentProject?.projectId, refreshIssues],
  );

  const updateIssue = useCallback(
    async (issueId: string, input: Record<string, unknown>) => {
      if (!currentProject) return;
      await readApiJson(
        await api.linear.updateIssue(currentProject.projectId, issueId, input),
      );
      await refreshIssues();
    },
    [currentProject?.projectId, refreshIssues],
  );

  const contextValue = useMemo(
    () => ({
      currentProject,
      setCurrentProject,
      link,
      issues,
      states,
      loading,
      error,
      refreshIssues,
      refreshLink,
      createIssue,
      updateIssue,
    }),
    [
      currentProject,
      link,
      issues,
      states,
      loading,
      error,
      refreshIssues,
      refreshLink,
      createIssue,
      updateIssue,
    ],
  );
  return (
    <LinearTasksContext.Provider value={contextValue}>
      {children}
    </LinearTasksContext.Provider>
  );
}
