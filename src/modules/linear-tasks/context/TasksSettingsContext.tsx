import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { api, readApiJson } from "@/shared/api";
import { useAuth } from "@/modules/auth";
import {
  readUserPreference,
  subscribeToUserPreferences,
  writeUserPreference,
} from "@/shared/userSettings";
import type { LinearStatus } from "@/shared/types";

type TasksSettingsValue = {
  tasksEnabled: boolean;
  setTasksEnabled: Dispatch<SetStateAction<boolean>>;
  toggleTasksEnabled: () => void;
  status: LinearStatus | null;
  refreshStatus: () => Promise<void>;
};
const TasksSettingsContext = createContext<TasksSettingsValue | null>(null);

/** Used by settings, chat, and workspace to read the Tasks preference. */
export function useTasksSettings() {
  const context = useContext(TasksSettingsContext);
  if (!context) throw new Error("TasksSettingsProvider is required");
  return context;
}

/** Mounted by App to provide the Tasks preference and Linear connection status. */
export function TasksSettingsProvider({ children }: { children: ReactNode }) {
  const { token } = useAuth();
  // This preference controls whether Tasks appears in the workspace.
  const [tasksEnabled, setEnabled] = useState(() =>
    readUserPreference("tasksEnabled", false),
  );
  // Connection status is shown in settings and the board empty state.
  const [status, setStatus] = useState<LinearStatus | null>(null);
  const setTasksEnabled = useCallback<Dispatch<SetStateAction<boolean>>>(
    (update) => {
      setEnabled((previous) => {
        const next = typeof update === "function" ? update(previous) : update;
        writeUserPreference("tasksEnabled", next);
        return next;
      });
    },
    [],
  );
  const toggleTasksEnabled = useCallback(
    () => setTasksEnabled((previous) => !previous),
    [setTasksEnabled],
  );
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
        setEnabled(readUserPreference("tasksEnabled", false)),
      ),
    [],
  );
  return (
    <TasksSettingsContext.Provider
      value={{
        tasksEnabled,
        setTasksEnabled,
        toggleTasksEnabled,
        status,
        refreshStatus,
      }}
    >
      {children}
    </TasksSettingsContext.Provider>
  );
}
