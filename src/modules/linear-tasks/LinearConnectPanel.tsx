import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ExternalLink, Loader2 } from 'lucide-react';
import { Button, Input } from '@/shared/ui';
import { useLinearOAuthConnect } from '@/modules/linear-tasks/hooks/useLinearOAuthConnect';

type Props = {
  connected: boolean;
  statusText: string;
  disabled?: boolean;
  reconnect?: boolean;
  onDisconnect?: () => void;
  variant?: 'settings' | 'board';
};

/** Used by settings and the task board to complete a Linear connection. */
export function LinearConnectPanel({
  connected,
  statusText,
  disabled,
  reconnect,
  onDisconnect,
  variant = 'settings',
}: Props) {
  const { t } = useTranslation('tasks');
  const { t: settingsT } = useTranslation('settings');
  const {
    connect,
    completeWithUrl,
    cancel,
    connecting,
    awaitingCallback,
    authorizeUrl,
    error,
  } = useLinearOAuthConnect();
  // The pasted callback stays editable if the server rejects it.
  const [callbackUrl, setCallbackUrl] = useState('');
  const validUrl =
    /(?:^|[?&])code=/.test(callbackUrl) &&
    /(?:^|[?&])state=/.test(callbackUrl);
  const connectButton = (
    <Button
      size="sm"
      disabled={disabled || connecting}
      onClick={() => {
        setCallbackUrl('');
        void connect();
      }}
    >
      {connecting && <Loader2 className="animate-spin" />}
      {variant === 'settings' && (connected || reconnect)
        ? settingsT('tasks.reconnect')
        : t(reconnect ? 'connection.reconnect' : 'connection.connect')}
    </Button>
  );

  return (
    <div className={variant === 'board' ? 'mx-auto w-full max-w-xl space-y-3' : 'space-y-3'}>
      {variant === 'settings' ? (
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-foreground">
              {settingsT('tasks.connection')}
            </div>
            <div className="mt-0.5 text-sm text-muted-foreground">{statusText}</div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end">
            {/* A healthy connection only needs Disconnect; Reconnect appears when the app changed. */}
            {!awaitingCallback && (!connected || reconnect) && connectButton}
            {connected && onDisconnect && (
              <Button size="sm" variant="outline" onClick={onDisconnect}>
                {settingsT('tasks.disconnect')}
              </Button>
            )}
          </div>
        </div>
      ) : !awaitingCallback ? connectButton : null}
      {awaitingCallback && (
        <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-4 text-left text-sm">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <Loader2 className="size-4 shrink-0 animate-spin" />
              <span>{t('connection.waitingApproval')}</span>
            </div>
            <Button size="sm" variant="outline" onClick={cancel}>
              {t('common.cancel')}
            </Button>
          </div>
          <p className="text-muted-foreground">
            {t('connection.pasteInstructions')}
          </p>
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (validUrl && !connecting) void completeWithUrl(callbackUrl);
            }}
          >
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                aria-label={t('connection.callbackUrl')}
                className="min-w-0 flex-1 font-mono"
                value={callbackUrl}
                onChange={(event) => setCallbackUrl(event.target.value)}
                placeholder={t('connection.pastePlaceholder')}
              />
              <Button type="submit" size="sm" disabled={!validUrl || connecting}>
                {connecting && <Loader2 className="animate-spin" />}
                {t('connection.completeSignIn')}
              </Button>
            </div>
            {error && <p role="alert" className="text-destructive">{error}</p>}
          </form>
          {authorizeUrl && (
            <p className="text-muted-foreground">
              {t('connection.popupDidNotOpen')}{' '}
              <a
                href={authorizeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:underline"
              >
                {t('connection.openSignIn')}
                <ExternalLink className="size-3" />
              </a>
            </p>
          )}
        </div>
      )}
      {error && !awaitingCallback && (
        <p role="alert" className="text-sm text-destructive">{error}</p>
      )}
    </div>
  );
}
