import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown, Copy, ExternalLink } from 'lucide-react';
import { api, readApiJson, formatApiError } from '@/shared/api';
import type { LinearConfig } from '@/shared/types';
import {
  taskProviders,
  useTasksSettings,
  LinearConnectPanel,
} from '@/modules/linear-tasks';
import type { TaskProviderDefinition } from '@/modules/linear-tasks';
import {
  Badge,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Input,
} from '@/shared/ui';
import SettingsCard from '@/modules/settings/SettingsCard';
import SettingsRow from '@/modules/settings/SettingsRow';
import SettingsSection from '@/modules/settings/SettingsSection';
import SettingsToggle from '@/modules/settings/SettingsToggle';

function readExpanded(id: string) {
  try {
    return localStorage.getItem(`task-provider-expanded:${id}`) === 'true';
  } catch {
    return false;
  }
}

function LinearProviderCard({
  provider,
}: {
  provider: TaskProviderDefinition;
}) {
  const { t } = useTranslation('settings');
  const { t: taskText } = useTranslation('tasks');
  const { isProviderEnabled, setProviderEnabled, status, refreshStatus, agentIntegrationActive } =
    useTasksSettings();
  const enabled = isProviderEnabled(provider.id);
  // Configuration determines whether the custom app form or the default app is shown.
  const [config, setConfig] = useState<LinearConfig | null>(null);
  // The provider card remembers the user's expansion choice across settings visits.
  const [expanded, setExpanded] = useState(() => readExpanded(provider.id));
  // The advanced form opens for a custom app or when no app is available.
  const [advancedOpen, setAdvancedOpen] = useState(false);
  // These values stay local until Save is pressed.
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  // Copy feedback clears after a short delay.
  const [copied, setCopied] = useState(false);
  // Server and form errors appear beside the related controls.
  const [error, setError] = useState('');
  // Successful app changes give a brief confirmation.
  const [message, setMessage] = useState('');

  useEffect(() => {
    void api.linear
      .config()
      .then((response) => readApiJson<LinearConfig>(response))
      .then((value) => {
        setConfig(value);
        setClientId(value.customClientId ?? '');
        setAdvancedOpen(
          value.source === 'custom' ||
            (!value.defaultAvailable &&
              !value.hasCustomApp &&
              value.source !== 'env'),
        );
      })
      .catch((caught) => setError(formatApiError(caught)));
  }, []);
  useEffect(() => {
    if (enabled && status && !status.connected) setExpanded(true);
  }, [enabled, status?.connected]);
  useEffect(() => {
    try {
      localStorage.setItem(
        `task-provider-expanded:${provider.id}`,
        String(expanded),
      );
    } catch {
      // An unavailable localStorage only loses the remembered expansion choice.
    }
  }, [provider.id, expanded]);
  useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  async function saveConfig() {
    setError('');
    try {
      const updated = await readApiJson<LinearConfig>(
        await api.linear.saveConfig(clientId, clientSecret || undefined),
      );
      setConfig(updated);
      setClientSecret('');
      setMessage(t('tasks.saved'));
      await refreshStatus();
    } catch (caught) {
      setError(formatApiError(caught));
    }
  }
  async function resetConfig() {
    setError('');
    try {
      const updated = await readApiJson<LinearConfig>(
        await api.linear.deleteConfig(),
      );
      setConfig(updated);
      setClientId('');
      setClientSecret('');
      setMessage(t('tasks.resetDone'));
      await refreshStatus();
    } catch (caught) {
      setError(formatApiError(caught));
    }
  }
  async function disconnect() {
    setError('');
    try {
      await readApiJson(await api.linear.disconnect());
      await refreshStatus();
    } catch (caught) {
      setError(formatApiError(caught));
    }
  }
  async function copyRedirect() {
    if (!config) return;
    try {
      await navigator.clipboard.writeText(config.installRedirectUri);
      setCopied(true);
    } catch (caught) {
      setError(formatApiError(caught));
    }
  }

  const statusKey = !status?.configured
    ? 'unavailable'
    : status.needsReconnect
      ? 'needsReconnect'
      : status.connected
        ? 'connected'
        : 'notConnected';
  const Icon = provider.icon;
  return (
    <SettingsCard>
      <Collapsible open={expanded} onOpenChange={setExpanded}>
        <div className="flex flex-wrap items-center gap-3 px-4 py-4 sm:flex-nowrap">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
            <Icon className="size-6" />
          </div>
          <div className="min-w-0 flex-1 basis-[calc(100%-3.5rem)] sm:basis-auto">
            <div className="font-medium">{provider.name}</div>
            <div className="truncate text-sm text-muted-foreground">
              {t(provider.descriptionKey)}
              {status?.connected && status.organizationName
                ? ` · ${status.organizationName} / ${status.userName || t('tasks.user')}`
                : ''}
            </div>
          </div>
          <Badge
            variant={statusKey === 'connected' ? 'secondary' : 'outline'}
            className="shrink-0"
          >
            {t(`tasks.badge.${statusKey}`)}
          </Badge>
          <SettingsToggle
            checked={enabled}
            onChange={(value) => setProviderEnabled(provider.id, value)}
            ariaLabel={t('tasks.enableProvider', { provider: provider.name })}
          />
          <CollapsibleTrigger
            aria-label={t('tasks.expandProvider', { provider: provider.name })}
            className="rounded-md p-2 hover:bg-accent"
          >
            <ChevronDown
              className={`size-4 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
            />
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
          <div
            className={`border-t border-border py-2 ${enabled ? '' : 'opacity-60'}`}
          >
            <div className="px-4 py-3">
              <LinearConnectPanel
                variant="settings"
                connected={Boolean(status?.connected)}
                statusText={
                  status?.connected
                    ? t('tasks.connectedAs', {
                        organization: status.organizationName || 'Linear',
                        user: status.userName || t('tasks.user'),
                      })
                    : t('tasks.badge.notConnected')
                }
                disabled={!enabled || !status?.configured}
                reconnect={status?.needsReconnect}
                onDisconnect={() => void disconnect()}
              />
            </div>
            <SettingsRow label={taskText('agentTools')}>
              <div className="flex items-center gap-2">
                <Badge variant={agentIntegrationActive ? 'secondary' : 'outline'}>{agentIntegrationActive ? taskText('agentToolsActive') : taskText('agentToolsInactive')}</Badge>
                <span className="text-sm text-muted-foreground">{taskText(agentIntegrationActive ? 'agentToolsActiveDescription' : 'agentToolsInactiveDescription')}</span>
              </div>
            </SettingsRow>
            {!enabled && (
              <p className="px-4 pb-3 text-sm text-muted-foreground">
                {t('tasks.enableHint')}
              </p>
            )}
            <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
              <CollapsibleTrigger className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-medium hover:bg-accent">
                <ChevronDown
                  className={`size-4 transition-transform duration-200 ${advancedOpen ? 'rotate-180' : '-rotate-90'}`}
                />
                {t('tasks.advanced')}
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="pb-3">
                  {config?.source === 'env' ? (
                    <p className="px-4 py-2 text-sm text-muted-foreground">
                      {t('tasks.envProvided')}
                    </p>
                  ) : (
                    <>
                      {!config?.defaultAvailable && !config?.hasCustomApp && (
                        <p className="px-4 py-2 text-sm text-muted-foreground">
                          {t('tasks.defaultUnavailable')}
                        </p>
                      )}
                      <a
                        href={provider.docsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-4 py-2 text-sm text-primary hover:underline"
                      >
                        {t('tasks.linearSettings')}
                        <ExternalLink className="size-3" />
                      </a>
                      <SettingsRow label={t('tasks.redirectUri')} stacked>
                        <div className="flex min-w-0 items-center gap-2">
                          <Input
                            readOnly
                            aria-label={t('tasks.redirectUri')}
                            value={config?.installRedirectUri ?? ''}
                            className="min-w-0"
                          />
                          <Button
                            size="sm"
                            variant="outline"
                            aria-label={
                              copied ? t('tasks.copied') : t('tasks.copy')
                            }
                            onClick={() => void copyRedirect()}
                          >
                            {copied ? <Check /> : <Copy />}
                            {copied ? t('tasks.copied') : t('tasks.copy')}
                          </Button>
                        </div>
                      </SettingsRow>
                      <SettingsRow label={t('tasks.clientId')} stacked>
                        <Input
                          aria-label={t('tasks.clientId')}
                          value={clientId}
                          onChange={(event) => setClientId(event.target.value)}
                        />
                      </SettingsRow>
                      <SettingsRow
                        label={t('tasks.clientSecret')}
                        description={t('tasks.secretOptional')}
                        stacked
                      >
                        <Input
                          aria-label={t('tasks.clientSecret')}
                          type="password"
                          value={clientSecret}
                          onChange={(event) =>
                            setClientSecret(event.target.value)
                          }
                        />
                      </SettingsRow>
                      {error && (
                        <p
                          role="alert"
                          className="px-4 py-2 text-sm text-destructive"
                        >
                          {error}
                        </p>
                      )}
                      {message && (
                        <p
                          role="status"
                          className="px-4 py-2 text-sm text-muted-foreground"
                        >
                          {message}
                        </p>
                      )}
                      <div className="flex flex-wrap justify-end gap-2 px-4 py-2">
                        {config?.hasCustomApp && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void resetConfig()}
                          >
                            {t('tasks.resetDefault')}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          disabled={!clientId.trim()}
                          onClick={() => void saveConfig()}
                        >
                          {t('tasks.save')}
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              </CollapsibleContent>
            </Collapsible>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </SettingsCard>
  );
}

/** Used by Settings to configure task providers and their OAuth apps. */
export default function TasksSettingsTab() {
  const { t } = useTranslation('settings');
  return (
    <SettingsSection title={t('tasks.providersTitle')}>
      <div className="space-y-3">
        {taskProviders.map((provider) => (
          <LinearProviderCard key={provider.id} provider={provider} />
        ))}
      </div>
    </SettingsSection>
  );
}
