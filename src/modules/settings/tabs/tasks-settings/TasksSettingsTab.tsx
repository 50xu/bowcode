import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, readApiJson, formatApiError } from "@/shared/api";
import type { LinearConfig } from "@/shared/types";
import {
  useTasksSettings,
  useLinearOAuthConnect,
} from "@/modules/linear-tasks";
import SettingsCard from "@/modules/settings/SettingsCard";
import SettingsRow from "@/modules/settings/SettingsRow";
import SettingsSection from "@/modules/settings/SettingsSection";
import SettingsToggle from "@/modules/settings/SettingsToggle";

/** Used by Settings to configure Linear OAuth and the Tasks tab. */
export default function TasksSettingsTab() {
  const { t } = useTranslation("settings");
  const { tasksEnabled, setTasksEnabled, status, refreshStatus } =
    useTasksSettings();
  const {
    connect,
    connecting,
    error: connectionError,
  } = useLinearOAuthConnect();
  // Public app configuration provides the callback URI without exposing the secret.
  const [config, setConfig] = useState<LinearConfig | null>(null);
  // These input values are sent only when the user saves their OAuth app.
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  // Configuration and disconnect outcomes are displayed beside the controls.
  const [message, setMessage] = useState("");
  useEffect(() => {
    void api.linear
      .config()
      .then((response) => readApiJson<LinearConfig>(response))
      .then(setConfig)
      .catch((caught) => setMessage(formatApiError(caught)));
  }, []);
  async function saveConfig() {
    try {
      setConfig(
        await readApiJson<LinearConfig>(
          await api.linear.saveConfig(clientId, clientSecret),
        ),
      );
      setClientSecret("");
      await refreshStatus();
      setMessage(t("tasks.saved"));
    } catch (caught) {
      setMessage(formatApiError(caught));
    }
  }
  async function disconnect() {
    try {
      await readApiJson(await api.linear.disconnect());
      await refreshStatus();
      setMessage("");
    } catch (caught) {
      setMessage(formatApiError(caught));
    }
  }
  return (
    <div className="space-y-6">
      <SettingsSection title={t("tabs.tasks")}>
        <SettingsCard divided>
          <SettingsRow
            label={t("tasks.settings.enableLabel")}
            description={t("tasks.settings.enableDescription")}
          >
            <SettingsToggle
              checked={tasksEnabled}
              onChange={setTasksEnabled}
              ariaLabel={t("tasks.settings.enableLabel")}
            />
          </SettingsRow>
        </SettingsCard>
        <SettingsCard divided>
          <SettingsRow
            label={t("tasks.oauthApp")}
            description={t("tasks.oauthDescription")}
          >
            <a
              href="https://linear.app/settings/api/applications"
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm text-blue-600 underline"
            >
              {t("tasks.linearSettings")}
            </a>
          </SettingsRow>
          <SettingsRow label={t("tasks.redirectUri")} stacked>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 break-all text-xs">
                {config?.redirectUri}
              </code>
              <button
                onClick={() =>
                  void navigator.clipboard.writeText(config?.redirectUri ?? "")
                }
                className="rounded border px-2 py-1 text-sm"
              >
                {t("tasks.copy")}
              </button>
            </div>
          </SettingsRow>
          <SettingsRow label={t("tasks.clientId")} stacked>
            <input
              aria-label={t("tasks.clientId")}
              value={clientId}
              onChange={(event) => setClientId(event.target.value)}
              disabled={config?.clientIdSource === "env"}
              className="w-full rounded border bg-background p-2 disabled:opacity-50"
            />
          </SettingsRow>
          <SettingsRow label={t("tasks.clientSecret")} stacked>
            <input
              aria-label={t("tasks.clientSecret")}
              type="password"
              value={clientSecret}
              onChange={(event) => setClientSecret(event.target.value)}
              disabled={config?.clientIdSource === "env"}
              className="w-full rounded border bg-background p-2 disabled:opacity-50"
            />
          </SettingsRow>
          {config?.clientIdSource === "env" && (
            <p className="px-4 py-2 text-sm text-muted-foreground">
              {t("tasks.envProvided")}
            </p>
          )}
          <div className="flex justify-end px-4 py-3">
            <button
              disabled={
                config?.clientIdSource === "env" || !clientId || !clientSecret
              }
              onClick={() => void saveConfig()}
              className="rounded bg-blue-600 px-3 py-2 text-sm text-white disabled:opacity-50"
            >
              {t("tasks.save")}
            </button>
          </div>
        </SettingsCard>
        <SettingsCard divided>
          <SettingsRow
            label={t("tasks.connection")}
            description={
              status?.connected
                ? t("tasks.connectedAs", {
                    organization: status.organizationName || "Linear",
                    user: status.userName || t("tasks.user"),
                  })
                : t("tasks.notConnected")
            }
          >
            {status?.connected ? (
              <button
                onClick={() => void disconnect()}
                className="rounded border px-3 py-2 text-sm"
              >
                {t("tasks.disconnect")}
              </button>
            ) : (
              <button
                disabled={!status?.configured || connecting}
                onClick={() => void connect()}
                className="rounded bg-blue-600 px-3 py-2 text-sm text-white disabled:opacity-50"
              >
                {t("tasks.connect")}
              </button>
            )}
          </SettingsRow>
        </SettingsCard>
        {(message || connectionError) && (
          <p role="status" className="text-sm text-red-600">
            {message || connectionError}
          </p>
        )}
      </SettingsSection>
    </div>
  );
}
