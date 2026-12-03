import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api, readApiJson, formatApiError } from "@/shared/api";
import { useLinearTasks, useTasksSettings } from '@/modules/linear-tasks';

type Result = {
  created: Array<{ identifier: string; url: string; title: string }>;
  errors: string[];
};

/** Used by the PRD editor to prepare an agent prompt and import generated issues. */
export default function GenerateTasksModal({
  isOpen,
  fileName,
  projectId,
  onClose,
}: {
  isOpen: boolean;
  fileName: string;
  projectId?: string;
  onClose: () => void;
}) {
  const { t } = useTranslation("tasks");
  const { link } = useLinearTasks();
  const { agentIntegrationActive } = useTasksSettings();
  // Import results remain visible until this dialog closes.
  const [result, setResult] = useState<Result | null>(null);
  // Import failure is shown separately from per-issue errors.
  const [error, setError] = useState("");
  if (!isOpen) return null;
  const baseName = fileName.replace(/\.(md|txt)$/i, "");
  const prompt = agentIntegrationActive
    ? t('generate.agentPrompt', { fileName })
    : t('generate.prompt', { fileName, baseName });
  async function importIssues() {
    if (!projectId) return;
    try {
      setResult(
        await readApiJson<Result>(
          await api.linear.importIssues(projectId, fileName),
        ),
      );
      setError("");
    } catch (caught) {
      setError(formatApiError(caught));
    }
  }
  return (
    <div
      role="dialog"
      aria-label={t("generate.title")}
      className="fixed inset-0 z-[300] flex items-center justify-center bg-black/50 p-4"
    >
      <div className="w-full max-w-lg space-y-4 rounded-xl bg-white p-6 dark:bg-gray-800">
        <h2 className="text-lg font-semibold">{t("generate.title")}</h2>
        <p>{t("generate.stepOne")}</p>
        <pre className="whitespace-pre-wrap rounded bg-gray-100 p-3 text-xs dark:bg-gray-900">
          {prompt}
        </pre>
        <button
          onClick={() => void navigator.clipboard.writeText(prompt)}
          className="rounded border px-2 py-1"
        >
          {t("generate.copyPrompt")}
        </button>
        {!agentIntegrationActive && <p>{t("generate.stepTwo")}</p>}
        {!agentIntegrationActive && <button
          disabled={!link || !projectId}
          onClick={() => void importIssues()}
          className="rounded bg-blue-600 px-3 py-2 text-white disabled:opacity-50"
        >
          {t("generate.import")}
        </button>}
        {!link && <p>{t("generate.linkFirst")}</p>}
        {error && (
          <p role="alert" className="text-red-600">
            {error}
          </p>
        )}
        {result && (
          <div>
            <ul>
              {result.created.map((issue) => (
                <li key={issue.identifier}>
                  <a
                    href={issue.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline"
                  >
                    {issue.identifier} {issue.title}
                  </a>
                </li>
              ))}
            </ul>
            {result.errors.map((item, index) => (
              <p key={index}>{item}</p>
            ))}
          </div>
        )}
        <button onClick={onClose} className="block">
          {t("common.close")}
        </button>
      </div>
    </div>
  );
}
