import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/shared/utils';
import type { InlineShellRun } from '@/shared/types';

type InlineShellResultProps = { run: InlineShellRun; sharedOnNextMessage: boolean };

/** Used by chat command rows and Markdown code blocks to show local execution output. */
export function InlineShellResult({ run, sharedOnNextMessage }: InlineShellResultProps) {
  const { t } = useTranslation('chat');
  // Users can collapse long output without losing the run status or share note.
  const [open, setOpen] = useState(true);
  const result = run.result;
  const duration = result ? `${(result.durationMs / 1000).toFixed(1)}s` : '';
  const header = run.status === 'running' ? t('inlineRun.running')
    : run.status === 'cancelled' ? t('inlineRun.cancelled')
      : run.status === 'error' ? run.error || t('inlineRun.error')
        : result?.timedOut ? t('inlineRun.timedOut', { seconds: Math.round(result.durationMs / 1000) })
          : t('inlineRun.outputHeader', { code: result?.exitCode ?? '?', duration });
  const output = result?.output || t('inlineRun.noOutput');
  const failed = run.status === 'error' || (result && (result.timedOut || result.exitCode !== 0));
  return (
    <div className={cn('border-t border-border bg-muted/40 text-xs', failed && 'border-red-500/40')}>
      <button type="button" onClick={() => setOpen((value) => !value)}
        className={cn('flex w-full items-center gap-1 px-3 py-2 text-left text-muted-foreground', failed && 'text-red-600 dark:text-red-400')}
        aria-expanded={open}>
        <ChevronDown className={cn('h-3 w-3 shrink-0', !open && '-rotate-90')} />
        <span className="min-w-0 truncate">{header}</span>
      </button>
      {open && result && <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-all px-3 pb-2 font-mono text-xs text-foreground">{output}</pre>}
      {sharedOnNextMessage && <div className="px-3 pb-2 text-muted-foreground">{t('inlineRun.willShare')}</div>}
    </div>
  );
}
