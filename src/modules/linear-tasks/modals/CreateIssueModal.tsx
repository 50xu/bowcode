import { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatApiError } from "@/shared/api";
import type { LinearWorkflowState } from "@/shared/types";
import { useLinearTasks } from "@/modules/linear-tasks/context/LinearTasksContext";

type Props = { states: LinearWorkflowState[]; onClose: () => void };

/** Used by TaskBoard to create a Linear issue in the linked team. */
export default function CreateIssueModal({ states, onClose }: Props) {
  const { t } = useTranslation("tasks");
  const { createIssue } = useLinearTasks();
  // The title is required by Linear and kept until creation succeeds.
  const [title, setTitle] = useState("");
  // The description is optional issue content.
  const [description, setDescription] = useState("");
  // Priority zero uses the team's default priority.
  const [priority, setPriority] = useState(0);
  // An empty state selection uses the Linear team's default state.
  const [stateId, setStateId] = useState("");
  // A failed mutation leaves the form open and displays the server message.
  const [error, setError] = useState("");
  // Saving prevents duplicate submissions.
  const [saving, setSaving] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await createIssue({
        title,
        description,
        priority,
        ...(stateId ? { stateId } : {}),
      });
      onClose();
    } catch (caught) {
      setError(formatApiError(caught));
    } finally {
      setSaving(false);
    }
  }
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("create.title")}
      className="fixed inset-0 z-[300] flex items-center justify-center bg-black/50 p-4"
    >
      <form
        onSubmit={(event) => void submit(event)}
        className="w-full max-w-lg space-y-4 rounded-xl bg-white p-6 shadow-xl dark:bg-gray-800"
      >
        <h2 className="text-lg font-semibold">{t("create.title")}</h2>
        <label className="block text-sm">
          {t("board.title")}
          <input
            required
            className="mt-1 w-full rounded border p-2 dark:bg-gray-900"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <label className="block text-sm">
          {t("create.description")}
          <textarea
            className="mt-1 w-full rounded border p-2 dark:bg-gray-900"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        <div className="flex gap-2">
          <label className="flex-1 text-sm">
            {t("board.priority")}
            <select
              className="mt-1 w-full rounded border p-2 dark:bg-gray-900"
              value={priority}
              onChange={(event) => setPriority(Number(event.target.value))}
            >
              {[0, 1, 2, 3, 4].map((value) => (
                <option key={value} value={value}>
                  {t("board.priorityValue", { priority: value })}
                </option>
              ))}
            </select>
          </label>
          <label className="flex-1 text-sm">
            {t("board.state")}
            <select
              className="mt-1 w-full rounded border p-2 dark:bg-gray-900"
              value={stateId}
              onChange={(event) => setStateId(event.target.value)}
            >
              <option value="">{t("create.defaultState")}</option>
              {states.map((state) => (
                <option key={state.id} value={state.id}>
                  {state.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded border px-3 py-2"
          >
            {t("common.cancel")}
          </button>
          <button
            disabled={saving}
            type="submit"
            className="rounded bg-blue-600 px-3 py-2 text-white disabled:opacity-50"
          >
            {t("board.createIssue")}
          </button>
        </div>
      </form>
    </div>
  );
}
