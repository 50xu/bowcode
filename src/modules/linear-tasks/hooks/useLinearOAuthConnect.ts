import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, readApiJson, formatApiError } from "@/shared/api";
import { useTasksSettings } from "@/modules/linear-tasks/context/TasksSettingsContext";

/** Used by settings and the board empty state to complete Linear's popup OAuth flow. */
export function useLinearOAuthConnect() {
  const { t } = useTranslation("tasks");
  const { status, refreshStatus } = useTasksSettings();
  // The current connection attempt's result is shown where the hook is mounted.
  const [error, setError] = useState<string | null>(null);
  // A pending attempt disables repeat clicks until the popup reports or polling times out.
  const [connecting, setConnecting] = useState(false);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanupRef.current?.(), []);

  const connect = useCallback(async () => {
    cleanupRef.current?.();
    setError(null);
    setConnecting(true);
    try {
      const { authorizeUrl } = await readApiJson<{ authorizeUrl: string }>(
        await api.linear.start(),
      );
      const popup = window.open(
        authorizeUrl,
        "linear-oauth",
        "width=600,height=720",
      );
      if (!popup) {
        throw new Error(t("connection.popupBlocked"));
      }
      let attempts = 0;
      let finished = false;
      const finish = (message?: string) => {
        if (finished) return;
        finished = true;
        cleanupRef.current?.();
        cleanupRef.current = null;
        setConnecting(false);
        if (message) setError(message);
        void refreshStatus();
      };
      const onMessage = (event: MessageEvent) => {
        if (
          event.origin !== window.location.origin ||
          event.data?.type !== "bowcode-linear-oauth"
        )
          return;
        finish(
          event.data.ok
            ? undefined
            : event.data.error || t("connection.failed"),
        );
      };
      const interval = window.setInterval(async () => {
        attempts += 1;
        try {
          const nextStatus = await readApiJson<{ connected: boolean }>(
            await api.linear.status(),
          );
          if (nextStatus.connected) {
            finish();
            return;
          }
        } catch {
          // A callback message can still finish the flow after a transient status error.
        }
        if (attempts >= 60) finish(t("connection.timedOut"));
      }, 2_000);
      window.addEventListener("message", onMessage);
      cleanupRef.current = () => {
        window.clearInterval(interval);
        window.removeEventListener("message", onMessage);
      };
    } catch (caught) {
      setError(formatApiError(caught));
      setConnecting(false);
    }
  }, [refreshStatus, t]);

  return { connect, connecting, error, connected: Boolean(status?.connected) };
}
