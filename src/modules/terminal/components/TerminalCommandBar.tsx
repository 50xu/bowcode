import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { appendTerminalHistory, loadTerminalHistory } from '@/modules/terminal/utils/terminalHistory';

type Props = { projectPath: string; onRun: (command: string) => void; onEscape: () => void };

/** Used by TerminalView to enter and revisit commands without relying on terminal key handling. */
export function TerminalCommandBar({ projectPath, onRun, onEscape }: Props) {
  const { t } = useTranslation('common');
  // The draft can contain native pasted text and stays intact during history browsing.
  const [draft, setDraft] = useState('');
  const historyRef = useRef<string[]>([]);
  const positionRef = useRef(0);
  const savedDraftRef = useRef('');
  useEffect(() => { historyRef.current = loadTerminalHistory(projectPath); positionRef.current = historyRef.current.length; setDraft(''); }, [projectPath]);
  const run = () => {
    if (!draft.trim()) return;
    onRun(draft);
    historyRef.current = appendTerminalHistory(projectPath, loadTerminalHistory(projectPath), draft);
    positionRef.current = historyRef.current.length;
    savedDraftRef.current = '';
    setDraft('');
  };
  return <div className="-mx-3 flex shrink-0 items-end gap-2 border-t border-[#262B40] bg-[#0F1222] px-3 py-1.5">
    <textarea aria-label={t('terminal.commandBarLabel')} placeholder={t('terminal.commandBarPlaceholder')} value={draft} rows={1} autoCapitalize="off" autoCorrect="off" spellCheck={false} className="max-h-24 min-w-0 flex-1 resize-none rounded-md border border-[#262B40] bg-[#141729] px-2 py-1.5 font-mono text-sm outline-none [field-sizing:content] focus:border-[#4FD1C5]" onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') { event.preventDefault(); onEscape(); return; }
      if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); run(); return; }
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      const textarea = event.currentTarget;
      const before = draft.slice(0, textarea.selectionStart);
      const after = draft.slice(textarea.selectionStart);
      if (event.key === 'ArrowUp' && before.includes('\n')) return;
      if (event.key === 'ArrowDown' && after.includes('\n')) return;
      if (event.key === 'ArrowUp' && positionRef.current === historyRef.current.length) {
        historyRef.current = loadTerminalHistory(projectPath);
        positionRef.current = historyRef.current.length;
      }
      const history = historyRef.current;
      if (event.key === 'ArrowUp' && positionRef.current > 0) {
        event.preventDefault();
        if (positionRef.current === history.length) savedDraftRef.current = draft;
        positionRef.current -= 1; setDraft(history[positionRef.current]);
      } else if (event.key === 'ArrowDown' && positionRef.current < history.length) {
        event.preventDefault(); positionRef.current += 1;
        setDraft(positionRef.current === history.length ? savedDraftRef.current : history[positionRef.current]);
      }
    }} />
    <button type="button" onClick={run} className="shrink-0 rounded-md bg-[#4FD1C5] px-3 py-1.5 text-sm font-medium text-[#0F1222]">{t('terminal.run')}</button>
  </div>;
}
