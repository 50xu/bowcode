import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, readApiJson, formatApiError } from '@/shared/api';
import { useTasksSettings } from '@/modules/linear-tasks/context/TasksSettingsContext';

/** Used by settings and the board empty state to complete Linear's popup OAuth flow. */
export function useLinearOAuthConnect() {
  const { t } = useTranslation('tasks');
  const { status, refreshStatus } = useTasksSettings();
  // The current connection attempt's result is shown where the hook is mounted.
  const [error, setError] = useState<string | null>(null);
  // Opening the browser and submitting a pasted URL disable repeat clicks while in flight.
  const [connecting, setConnecting] = useState(false);
  // The fallback panel stays visible while a browser callback or pasted URL is pending.
  const [awaitingCallback, setAwaitingCallback] = useState(false);
  // A blocked popup leaves the authorize URL available as a direct link.
  const [authorizeUrl, setAuthorizeUrl] = useState<string | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanupRef.current?.(), []);

  const connect = useCallback(async () => {
    cleanupRef.current?.();
    setError(null);
    setConnecting(true);
    setAuthorizeUrl(null);
    try {
      const { authorizeUrl } = await readApiJson<{ authorizeUrl: string }>(
        await api.linear.start(),
      );
      const popup = window.open(
        authorizeUrl,
        'linear-oauth',
        'width=600,height=720',
      );
      if (!popup) {
        setAuthorizeUrl(authorizeUrl);
      } else {
        setAuthorizeUrl(null);
      }
      setAwaitingCallback(true);
      let attempts = 0;
      let finished = false;
      const finish = (message?: string) => {
        if (finished) return;
        finished = true;
        cleanupRef.current?.();
        cleanupRef.current = null;
        setConnecting(false);
        setAwaitingCallback(false);
        setAuthorizeUrl(null);
        if (message) setError(message);
        void refreshStatus();
      };
      const onMessage = (event: MessageEvent) => {
        if (
          event.origin !== window.location.origin ||
          event.data?.type !== 'bowcode-linear-oauth'
        )
          return;
        finish(
          event.data.ok
            ? undefined
            : event.data.error || t('connection.failed'),
        );
      };
      const interval = window.setInterval(async () => {
        attempts += 1;
        try {
          const nextStatus = await readApiJson<{
            connected: boolean;
            needsReconnect: boolean;
          }>(
            await api.linear.status(),
          );
          if (
            (!status?.connected || status.needsReconnect) &&
            nextStatus.connected &&
            !nextStatus.needsReconnect
          ) {
            finish();
            return;
          }
        } catch {
          // A callback message can still finish the flow after a transient status error.
        }
        if (attempts >= 60) {
          window.clearInterval(interval);
          setError(t('connection.timedOut'));
        }
      }, 2_000);
      window.addEventListener('message', onMessage);
      cleanupRef.current = () => {
        window.clearInterval(interval);
        window.removeEventListener('message', onMessage);
      };
      setConnecting(false);
    } catch (caught) {
      setError(formatApiError(caught));
      setConnecting(false);
      setAwaitingCallback(false);
    }
  }, [refreshStatus, status?.connected, status?.needsReconnect, t]);

  const completeWithUrl = useCallback(async (callbackUrl: string) => {
    setError(null);
    setConnecting(true);
    try {
      await readApiJson(await api.linear.complete(callbackUrl));
      cleanupRef.current?.();
      cleanupRef.current = null;
      setAwaitingCallback(false);
      setAuthorizeUrl(null);
      await refreshStatus();
    } catch (caught) {
      setError(formatApiError(caught));
    } finally {
      setConnecting(false);
    }
  }, [refreshStatus]);

  const cancel = useCallback(() => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    setAwaitingCallback(false);
    setAuthorizeUrl(null);
    setConnecting(false);
    setError(null);
  }, []);

  return { connect, completeWithUrl, cancel, connecting, awaitingCallback, authorizeUrl, error, connected: Boolean(status?.connected) };
}
