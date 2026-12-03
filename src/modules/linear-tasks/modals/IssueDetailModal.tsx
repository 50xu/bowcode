import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import { useTranslation } from "react-i18next";
import { formatApiError } from "@/shared/api";
import type { LinearIssue, LinearWorkflowState } from "@/shared/types";
import { useLinearTasks } from "@/modules/linear-tasks/context/LinearTasksContext";

type Member = {
  id: string;
  name: string;
  displayName: string;
  avatarUrl: string | null;
};
type Props = {
  issue: LinearIssue;
  issues: LinearIssue[];
  states: LinearWorkflowState[];
  members: Member[];
  onClose: () => void;
};

/** Used by TaskBoard to read and edit a selected Linear issue. */
export default function IssueDetailModal({
  issue,
  issues,
  states,
  members,
  onClose,
}: Props) {
  const { t } = useTranslation("tasks");
  const { updateIssue } = useLinearTasks();
  // Local title edits remain available when a save fails.
  const [title, setTitle] = useState(issue.title);
  // Markdown source can be edited while the rendered preview stays visible.
  const [description, setDescription] = useState(issue.description ?? "");
  // Mutation failures are displayed inline without closing the issue.
  const [error, setError] = useState("");
  useEffect(() => {
    setTitle(issue.title);
    setDescription(issue.description ?? "");
  }, [issue.id, issue.title, issue.description]);
  async function save(input: Record<string, unknown>) {
    setError("");
    try {
      await updateIssue(issue.id, input);
    } catch (caught) {
      setError(formatApiError(caught));
    }
  }
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={issue.identifier}
      className="fixed inset-0 z-[300] flex items-center justify-center bg-black/50 p-4"
    >
      <div className="max-h-[85vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-xl bg-white p-6 shadow-xl dark:bg-gray-800">
        <div className="flex items-center justify-between">
          <span className="rounded bg-gray-100 px-2 py-1 font-mono text-xs dark:bg-gray-700">
            {issue.identifier}
          </span>
          <button onClick={onClose} className="rounded border px-3 py-1">
            {t("common.close")}
          </button>
        </div>
        <input
          aria-label={t("board.title")}
          className="w-full rounded border p-2 text-xl font-semibold dark:bg-gray-900"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onBlur={() => {
            if (title !== issue.title) void save({ title });
          }}
        />
        {issue.description && (
          <div className="prose max-w-none dark:prose-invert">
            <ReactMarkdown>{issue.description}</ReactMarkdown>
          </div>
        )}
        <label className="block text-sm">
          {t("create.description")}
          <textarea
            className="mt-1 min-h-32 w-full rounded border p-2 dark:bg-gray-900"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            onBlur={() => {
              if (description !== (issue.description ?? ""))
                void save({ description });
            }}
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm">
            {t("board.state")}
            <select
              className="mt-1 w-full rounded border p-2 dark:bg-gray-900"
              value={issue.state.id}
              onChange={(event) => void save({ stateId: event.target.value })}
            >
              {states.map((state) => (
                <option key={state.id} value={state.id}>
                  {state.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            {t("board.priority")}
            <select
              className="mt-1 w-full rounded border p-2 dark:bg-gray-900"
              value={issue.priority}
              onChange={(event) =>
                void save({ priority: Number(event.target.value) })
              }
            >
              {[0, 1, 2, 3, 4].map((value) => (
                <option key={value} value={value}>
                  {t("board.priorityValue", { priority: value })}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            {t("board.assignee")}
            <select
              className="mt-1 w-full rounded border p-2 dark:bg-gray-900"
              value={issue.assignee?.id ?? ""}
              onChange={(event) =>
                void save({ assigneeId: event.target.value || null })
              }
            >
              <option value="">{t("detail.unassigned")}</option>
              {members.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.displayName || member.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div>
          <h3 className="text-sm font-semibold">{t("detail.subIssues")}</h3>
          {issue.children.length === 0 ? (
            <p className="text-sm text-gray-500">{t("detail.none")}</p>
          ) : (
            <ul className="list-inside list-disc text-sm">
              {issue.children.map((id) => {
                const child = issues.find((item) => item.id === id);
                return (
                  <li key={id}>
                    {child ? `${child.identifier} ${child.title}` : id}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <a
          href={issue.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-blue-600 underline"
        >
          {t("board.openInLinear")}
        </a>
      </div>
    </div>
  );
}
