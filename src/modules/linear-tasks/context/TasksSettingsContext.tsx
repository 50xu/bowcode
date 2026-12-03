import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { api, readApiJson } from '@/shared/api';
import { useAuth } from '@/modules/auth';
import {
  readUserPreference,
  subscribeToUserPreferences,
  writeUserPreference,
} from '@/shared/userSettings';
import type { LinearStatus } from '@/shared/types';

type TasksSettingsValue = {
  tasksEnabled: boolean;
  isProviderEnabled: (id: string) => boolean;
  setProviderEnabled: (id: string, enabled: boolean) => void;
  status: LinearStatus | null;
  refreshStatus: () => Promise<void>;
};
const TasksSettingsContext = createContext<TasksSettingsValue | null>(null);

function readTaskProviders(): Record<string, { enabled: boolean }> {
  const legacyEnabled = readUserPreference('tasksEnabled', false);
  const fallback: Record<string, { enabled: boolean }> = legacyEnabled
    ? { linear: { enabled: true } }
    : {};
  return readUserPreference('taskProviders', fallback);
}

/** Used by settings, chat, and workspace to read the Tasks preference. */
export function useTasksSettings() {
  const context = useContext(TasksSettingsContext);
  if (!context) throw new Error('TasksSettingsProvider is required');
  return context;
}

/** Mounted by App to provide the Tasks preference and Linear connection status. */
export function TasksSettingsProvider({ children }: { children: ReactNode }) {
  const { token } = useAuth();
  // Provider flags decide which task integrations are active.
  const [taskProviders, setTaskProviders] = useState<
    Record<string, { enabled: boolean }>
  >(readTaskProviders);
  const tasksEnabled = Object.values(taskProviders).some(
    (provider) => provider.enabled,
  );
  const isProviderEnabled = useCallback(
    (id: string) => Boolean(taskProviders[id]?.enabled),
    [taskProviders],
  );
  const setProviderEnabled = useCallback(
    (id: string, enabled: boolean) => {
      const next = { ...taskProviders, [id]: { enabled } };
      setTaskProviders(next);
      writeUserPreference('taskProviders', next);
    },
    [taskProviders],
  );
  // Connection status is shown in settings and the board empty state.
  const [status, setStatus] = useState<LinearStatus | null>(null);
  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await readApiJson<LinearStatus>(await api.linear.status()));
    } catch {
      setStatus(null);
    }
  }, []);
  useEffect(() => {
    if (token) void refreshStatus();
  }, [token, refreshStatus]);
  useEffect(
    () =>
      subscribeToUserPreferences(() =>
        setTaskProviders(readTaskProviders()),
      ),
    [],
  );
  return (
    <TasksSettingsContext.Provider
      value={{
        tasksEnabled,
        isProviderEnabled,
        setProviderEnabled,
        status,
        refreshStatus,
      }}
    >
      {children}
    </TasksSettingsContext.Provider>
  );
}
