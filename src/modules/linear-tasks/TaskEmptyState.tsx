import { FileText, Link2, Settings } from 'lucide-react';
import { Button } from '@/shared/ui';
import { useTasksSettings } from '@/modules/linear-tasks/context/TasksSettingsContext';
import { useTranslation } from 'react-i18next';
import { LinearConnectPanel } from '@/modules/linear-tasks/LinearConnectPanel';

type Props = {
  reason:
    | 'disabled'
    | 'needsReconnect'
    | 'notConfigured'
    | 'notConnected'
    | 'notLinked'
    | 'noIssues';
  onLink?: () => void;
  onCreate?: () => void;
  onWritePrd?: () => void;
  onOpenSettings?: () => void;
};

/** Used by TaskBoard to explain the current Linear setup or empty issue state. */
export default function TaskEmptyState({
  reason,
  onLink,
  onCreate,
  onWritePrd,
  onOpenSettings,
}: Props) {
  const { t } = useTranslation('tasks');
  const { isProviderEnabled } = useTasksSettings();
  const Icon =
    reason === 'notLinked'
      ? Link2
      : reason === 'noIssues'
        ? FileText
        : Settings;
  return (
    <div className="py-12 text-center">
      <div className="mx-auto max-w-xl">
        <Icon className="mx-auto mb-4 h-12 w-12 text-blue-600 dark:text-blue-400" />
        <h3 className="mb-2 text-lg font-semibold text-gray-900 dark:text-white">
          {t(`empty.${reason}.title`)}
        </h3>
        <p className="mb-6 text-sm text-gray-600 dark:text-gray-400">
          {t(`empty.${reason}.description`)}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          {(reason === 'disabled' || reason === 'notConfigured') && (
            <Button size="sm" variant="outline" onClick={onOpenSettings}>
              {t('empty.openSettings')}
            </Button>
          )}
          {(reason === 'notConnected' || reason === 'needsReconnect') && (
            <LinearConnectPanel
              variant="board"
              connected={false}
              statusText={t(`empty.${reason}.description`)}
              disabled={!isProviderEnabled('linear')}
              reconnect={reason === 'needsReconnect'}
            />
          )}
          {reason === 'notLinked' && (
            <Button size="sm" onClick={onLink}>
              {t('connection.linkProject')}
            </Button>
          )}
          {reason === 'noIssues' && (
            <>
              <Button size="sm" onClick={onCreate}>
                {t('board.createIssue')}
              </Button>
              <Button size="sm" variant="outline" onClick={onWritePrd}>
                {t('board.writePrd')}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
