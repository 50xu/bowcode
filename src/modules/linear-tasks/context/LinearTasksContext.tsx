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
  LinearTeam,
  LinearWorkflowState,
  Project,
} from '@/shared/types';

type Member = { id: string; name: string; displayName: string; avatarUrl: string | null };
type TeamMetadata = { states: LinearWorkflowState[]; members: Member[]; error: string | null };
type LinearTasksValue = {
  currentProject: Project | null;
  setCurrentProject: (project: Project | null) => void;
  link: LinearProjectLink | null;
  issues: LinearIssue[];
  states: LinearWorkflowState[];
  members: Member[];
  metadataError: string | null;
  teams: LinearTeam[];
  teamsLoading: boolean;
  teamsError: string | null;
  loadTeams: (retry?: boolean) => Promise<void>;
  initialLoading: boolean;
  refreshing: boolean;
  error: string | null;
  refreshIssues: () => Promise<void>;
  refreshLink: () => Promise<void>;
  createIssue: (input: Record<string, unknown>) => Promise<void>;
  updateIssue: (issueId: string, input: Record<string, unknown>) => Promise<void>;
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
  // The project selection scopes issue and link requests.
  const [currentProject, setCurrentProjectState] = useState<Project | null>(null);
  // The link determines the team and optional Linear project.
  const [link, setLink] = useState<LinearProjectLink | null>(null);
  // Issues remain mounted while background requests run.
  const [issues, setIssues] = useState<LinearIssue[]>([]);
  // Team metadata is reused when switching between projects on the same team.
  const [metadata, setMetadata] = useState<Record<string, TeamMetadata>>({});
  // The team list is fetched once per connected session.
  const [teams, setTeams] = useState<LinearTeam[]>([]);
  // Loading and errors allow the link dialog to show useful feedback.
  const [teamsLoading, setTeamsLoading] = useState(false);
  const [teamsError, setTeamsError] = useState<string | null>(null);
  // Initial loading is only for a project with no issues loaded yet.
  const [initialLoading, setInitialLoading] = useState(false);
  // Background refresh keeps the current board on screen.
  const [refreshing, setRefreshing] = useState(false);
  // Request failures remain visible until a successful refresh.
  const [error, setError] = useState<string | null>(null);
  const projectIdRef = useRef<string | null>(null);
  const linkKeyRef = useRef<string | null>(null);
  const loadedProjectRef = useRef<string | null>(null);
  const teamsLoadedRef = useRef(false);
  const teamsRequestRef = useRef<Promise<void> | null>(null);
  const metadataRef = useRef<Record<string, TeamMetadata>>({});
  const issueRequestRef = useRef(0);
  const pendingUpdatesRef = useRef(new Set<string>());

  const setCurrentProject = useCallback((project: Project | null) => {
    if (projectIdRef.current === (project?.projectId ?? null)) return;
    projectIdRef.current = project?.projectId ?? null;
    linkKeyRef.current = null;
    loadedProjectRef.current = null;
    issueRequestRef.current += 1;
    setCurrentProjectState(project);
    setLink(null);
    setIssues([]);
  }, []);

  const loadTeams = useCallback(async (retry = false) => {
    if (teamsLoadedRef.current && !retry) return;
    if (teamsRequestRef.current) return teamsRequestRef.current;
    setTeamsLoading(true);
    const request = (async () => {
      try {
        setTeams(await readApiJson<LinearTeam[]>(await api.linear.teams()));
        teamsLoadedRef.current = true;
        setTeamsError(null);
      } catch (caught) {
        setTeamsError(formatApiError(caught));
      } finally {
        setTeamsLoading(false);
        teamsRequestRef.current = null;
      }
    })();
    teamsRequestRef.current = request;
    return request;
  }, []);

  const refreshLink = useCallback(async () => {
    if (!currentProject || !linearEnabled) {
      setLink(null);
      return;
    }
    try {
      const next = await readApiJson<LinearProjectLink | null>(
        await api.linear.link(currentProject.projectId),
      );
      if (projectIdRef.current !== currentProject.projectId) return;
      const nextKey = next ? `${next.teamId}:${next.linearProjectId ?? ''}` : null;
      if (linkKeyRef.current !== nextKey) {
        linkKeyRef.current = nextKey;
        loadedProjectRef.current = null;
        setIssues([]);
      }
      setLink(next);
      setError(null);
    } catch (caught) {
      setError(formatApiError(caught));
    }
  }, [currentProject?.projectId, linearEnabled]);

  const refreshIssues = useCallback(async () => {
    if (!currentProject || !link || !linearEnabled) return;
    const projectId = currentProject.projectId;
    const requestId = ++issueRequestRef.current;
    if (loadedProjectRef.current === projectId) setRefreshing(true);
    else setInitialLoading(true);
    try {
      const teamId = link.teamId;
      const cached = metadataRef.current[teamId];
      const [nextIssues, stateResult, memberResult] = await Promise.all([
        api.linear.issues(projectId).then((response) => readApiJson<LinearIssue[]>(response)),
        cached && !cached.error
          ? Promise.resolve({ value: cached.states })
          : api.linear
              .states(teamId)
              .then((response) => readApiJson<LinearWorkflowState[]>(response))
              .then(
                (value) => ({ value }),
                (caught: unknown) => ({ error: formatApiError(caught) }),
              ),
        cached && !cached.error
          ? Promise.resolve({ value: cached.members })
          : api.linear
              .members(teamId)
              .then((response) => readApiJson<Member[]>(response))
              .then(
                (value) => ({ value }),
                (caught: unknown) => ({ error: formatApiError(caught) }),
              ),
      ]);
      if (requestId !== issueRequestRef.current || projectIdRef.current !== projectId) return;
      const nextMetadata = {
        states: 'value' in stateResult ? (stateResult.value ?? []) : (cached?.states ?? []),
        members: 'value' in memberResult ? (memberResult.value ?? []) : (cached?.members ?? []),
        error:
          'error' in stateResult
            ? (stateResult.error ?? null)
            : 'error' in memberResult
              ? (memberResult.error ?? null)
              : null,
      };
      metadataRef.current = { ...metadataRef.current, [teamId]: nextMetadata };
      setMetadata(metadataRef.current);
      // A poll cannot overwrite an optimistic mutation that is still pending.
      setIssues((previous) =>
        nextIssues.map((issue) =>
          pendingUpdatesRef.current.has(issue.id)
            ? (previous.find((item) => item.id === issue.id) ?? issue)
            : issue,
        ),
      );
      loadedProjectRef.current = projectId;
      setError(null);
    } catch (caught) {
      if (requestId === issueRequestRef.current) setError(formatApiError(caught));
    } finally {
      if (requestId === issueRequestRef.current) {
        setInitialLoading(false);
        setRefreshing(false);
      }
    }
  }, [currentProject?.projectId, link?.teamId, link?.linearProjectId, linearEnabled]);

  useEffect(() => {
    void refreshLink();
  }, [refreshLink]);
  useEffect(() => {
    void refreshIssues();
  }, [refreshIssues]);
  useEffect(() => {
    if (!currentProject || !link || !linearEnabled) return;
    let lastFocusRefresh = 0;
    const boardVisible = () =>
      document.visibilityState === 'visible' &&
      Boolean(document.querySelector('[data-linear-board="visible"]'));
    const onFocus = () => {
      if (boardVisible() && Date.now() - lastFocusRefresh >= 15_000) {
        lastFocusRefresh = Date.now();
        void refreshIssues();
      }
    };
    const interval = window.setInterval(() => {
      if (boardVisible()) void refreshIssues();
    }, 60_000);
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [currentProject?.projectId, link?.teamId, linearEnabled, refreshIssues]);

  const createIssue = useCallback(
    async (input: Record<string, unknown>) => {
      if (!currentProject) return;
      const created = await readApiJson<LinearIssue>(
        await api.linear.createIssue(currentProject.projectId, input),
      );
      setIssues((previous) => [created, ...previous]);
    },
    [currentProject?.projectId],
  );

  const updateIssue = useCallback(
    async (issueId: string, input: Record<string, unknown>) => {
      if (!currentProject) return;
      const before = issues.find((item) => item.id === issueId);
      if (!before) return;
      const team = metadataRef.current[link?.teamId ?? ''];
      const patch: Partial<LinearIssue> = {
        ...('title' in input ? { title: String(input.title) } : {}),
        ...('description' in input ? { description: String(input.description) } : {}),
        ...('priority' in input ? { priority: Number(input.priority) } : {}),
        ...('stateId' in input
          ? { state: team?.states.find((item) => item.id === input.stateId) ?? before.state }
          : {}),
        ...('assigneeId' in input
          ? {
              assignee:
                team?.members.find((item) => item.id === input.assigneeId) ??
                (input.assigneeId ? before.assignee : null),
            }
          : {}),
      };
      pendingUpdatesRef.current.add(issueId);
      setIssues((previous) =>
        previous.map((item) => (item.id === issueId ? { ...item, ...patch } : item)),
      );
      try {
        const saved = await readApiJson<LinearIssue>(
          await api.linear.updateIssue(currentProject.projectId, issueId, input),
        );
        setIssues((previous) => previous.map((item) => (item.id === issueId ? saved : item)));
        setError(null);
      } catch (caught) {
        setIssues((previous) => previous.map((item) => (item.id === issueId ? before : item)));
        setError(formatApiError(caught));
        throw caught;
      } finally {
        pendingUpdatesRef.current.delete(issueId);
      }
    },
    [currentProject?.projectId, issues, link?.teamId],
  );

  const contextValue = useMemo(
    () => ({
      currentProject,
      setCurrentProject,
      link,
      issues,
      states: link ? (metadata[link.teamId]?.states ?? []) : [],
      members: link ? (metadata[link.teamId]?.members ?? []) : [],
      metadataError: link ? (metadata[link.teamId]?.error ?? null) : null,
      teams,
      teamsLoading,
      teamsError,
      loadTeams,
      initialLoading,
      refreshing,
      error,
      refreshIssues,
      refreshLink,
      createIssue,
      updateIssue,
    }),
    [
      currentProject,
      setCurrentProject,
      link,
      issues,
      metadata,
      teams,
      teamsLoading,
      teamsError,
      loadTeams,
      initialLoading,
      refreshing,
      error,
      refreshIssues,
      refreshLink,
      createIssue,
      updateIssue,
    ],
  );
  return <LinearTasksContext.Provider value={contextValue}>{children}</LinearTasksContext.Provider>;
}
