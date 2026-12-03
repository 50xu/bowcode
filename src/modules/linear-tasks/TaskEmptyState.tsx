import { FileText, Link2, Settings } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useLinearOAuthConnect } from "@/modules/linear-tasks/hooks/useLinearOAuthConnect";

type Props = {
  reason: "notConfigured" | "notConnected" | "notLinked" | "noIssues";
  onLink?: () => void;
  onCreate?: () => void;
  onWritePrd?: () => void;
};

/** Used by TaskBoard to explain the current Linear setup or empty issue state. */
export default function TaskEmptyState({
  reason,
  onLink,
  onCreate,
  onWritePrd,
}: Props) {
  const { t } = useTranslation("tasks");
  const { connect, connecting, error } = useLinearOAuthConnect();
  const Icon =
    reason === "notLinked"
      ? Link2
      : reason === "noIssues"
        ? FileText
        : Settings;
  return (
    <div className="py-12 text-center">
      <div className="mx-auto max-w-md">
        <Icon className="mx-auto mb-4 h-12 w-12 text-blue-600 dark:text-blue-400" />
        <h3 className="mb-2 text-lg font-semibold text-gray-900 dark:text-white">
          {t(`empty.${reason}.title`)}
        </h3>
        <p className="mb-6 text-sm text-gray-600 dark:text-gray-400">
          {t(`empty.${reason}.description`)}
        </p>
        <div className="flex justify-center gap-2">
          {reason === "notConnected" && (
            <button
              disabled={connecting}
              onClick={() => void connect()}
              className="rounded-lg bg-blue-600 px-4 py-2 text-white disabled:opacity-50"
            >
              {t("connection.connect")}
            </button>
          )}
          {reason === "notLinked" && (
            <button
              onClick={onLink}
              className="rounded-lg bg-blue-600 px-4 py-2 text-white"
            >
              {t("connection.linkProject")}
            </button>
          )}
          {reason === "noIssues" && (
            <>
              <button
                onClick={onCreate}
                className="rounded-lg bg-blue-600 px-4 py-2 text-white"
              >
                {t("board.createIssue")}
              </button>
              <button
                onClick={onWritePrd}
                className="rounded-lg bg-purple-600 px-4 py-2 text-white"
              >
                {t("board.writePrd")}
              </button>
            </>
          )}
        </div>
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-600">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
