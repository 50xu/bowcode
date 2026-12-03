import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Input,
} from '@/shared/ui';
import { useLinearOAuthConnect } from '@/modules/linear-tasks/hooks/useLinearOAuthConnect';

type Props = {
  disabled?: boolean;
  reconnect?: boolean;
};

/** Used by settings and the task board to complete a Linear connection. */
export function LinearConnectPanel({ disabled, reconnect }: Props) {
  const { t } = useTranslation('tasks');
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

  return (
    <div className="space-y-3">
      {!awaitingCallback ? (
        <Button
          size="sm"
          disabled={disabled || connecting}
          onClick={() => void connect()}
        >
          {connecting && <Loader2 className="animate-spin" />}
          {t(reconnect ? 'connection.reconnect' : 'connection.connect')}
        </Button>
      ) : (
        <div className="space-y-3 rounded-md border border-border p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Loader2 className="size-4 animate-spin" />
            <span>{t('connection.finishInPopup')}</span>
            <Button size="sm" variant="ghost" onClick={cancel}>
              {t('common.cancel')}
            </Button>
          </div>
          {authorizeUrl && (
            <a
              href={authorizeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary underline"
            >
              {t('connection.openSignIn')}
            </a>
          )}
          <Collapsible>
            <CollapsibleTrigger className="text-left text-primary underline">
              {t('connection.pageDidNotLoad')}
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-2 pt-2">
              <p className="text-muted-foreground">
                {t('connection.pasteExplanation')}
              </p>
              <Input
                aria-label={t('connection.callbackUrl')}
                value={callbackUrl}
                onChange={(event) => setCallbackUrl(event.target.value)}
                placeholder={t('connection.callbackUrl')}
              />
              <Button
                size="sm"
                disabled={!validUrl || connecting}
                onClick={() => void completeWithUrl(callbackUrl)}
              >
                {connecting && <Loader2 className="animate-spin" />}
                {t('connection.completeSignIn')}
              </Button>
            </CollapsibleContent>
          </Collapsible>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
