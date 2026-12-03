import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, readApiJson, formatApiError } from '@/shared/api';
import { Button, Dialog, DialogContent, DialogTitle } from '@/shared/ui';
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
  const { t } = useTranslation('tasks');
  const { link } = useLinearTasks();
  const { agentIntegrationActive } = useTasksSettings();
  // Import feedback stays visible until this dialog closes.
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const baseName = fileName.replace(/\.(md|txt)$/i, '');
  const prompt = agentIntegrationActive
    ? t('generate.agentPrompt', { fileName })
    : t('generate.prompt', { fileName, baseName });
  async function importIssues() {
    if (!projectId) return;
    try {
      setResult(await readApiJson<Result>(await api.linear.importIssues(projectId, fileName)));
      setError('');
    } catch (caught) {
      setError(formatApiError(caught));
    }
  }
  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="left-0 top-0 h-full max-h-screen max-w-none translate-x-0 translate-y-0 overflow-y-auto rounded-none p-5 sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[90vh] sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl">
        <DialogTitle className="not-sr-only mb-4 text-lg font-semibold">
          {t('generate.title')}
        </DialogTitle>
        <div className="space-y-4">
          <p>{t('generate.stepOne')}</p>
          <pre className="whitespace-pre-wrap rounded bg-muted p-3 text-xs">{prompt}</pre>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void navigator.clipboard.writeText(prompt)}
          >
            {t('generate.copyPrompt')}
          </Button>
          {!agentIntegrationActive && <p>{t('generate.stepTwo')}</p>}
          {!agentIntegrationActive && (
            <Button disabled={!link || !projectId} onClick={() => void importIssues()}>
              {t('generate.import')}
            </Button>
          )}
          {!link && <p>{t('generate.linkFirst')}</p>}
          {error && (
            <p role="alert" className="text-destructive">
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
          <Button variant="ghost" onClick={onClose}>
            {t('common.close')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
