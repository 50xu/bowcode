import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { TerminalAccessories } from '@/modules/terminal/components/TerminalAccessories';
import { TerminalCommandBar } from '@/modules/terminal/components/TerminalCommandBar';
import { useTerminalTouchScroll, useTouchCaretAlignment } from '@/modules/terminal/hooks/useTerminalTouchScroll';
import { useXterm } from '@/modules/terminal/hooks/useXterm';
import { terminalInput, toggleModifier } from '@/modules/terminal/utils/terminalInput';
import { pastedLineCount } from '@/modules/terminal/utils/terminalShortcuts';
import type { Modifiers } from '@/modules/terminal/utils/terminalInput';
import { copyTextToClipboard } from '@/shared/utils';
import { getStoredAuthToken } from '@/shared/authToken';

export type TerminalActions = { input: (data: string) => void; paste: (text: string) => void; inject: (command: string, run: boolean) => void; isBusy: () => boolean; copy: () => void; requestPaste: () => void; focus: () => void };
type Props = { projectPath: string; terminalId: string; active: boolean; searchOpen: boolean; commandBarVisible: boolean; fontSize: number; onFontSize: (update: (size: number) => number) => void; onCloseSearch: () => void; onTitle: (title: string) => void; onStatus: (status: 'connected' | 'reconnecting' | 'closed') => void; onKillReady: (kill: () => void) => void; onActionsReady: (actions: TerminalActions) => void };

/** Rendered by TerminalView for each retained terminal tab. */
export function TerminalSession({ projectPath, terminalId, active, searchOpen, commandBarVisible, fontSize, onFontSize, onCloseSearch, onTitle, onStatus, onKillReady, onActionsReady }: Props) {
  const { t } = useTranslation('common');
  // The socket effect reads messages through a ref so a language change does not reconnect the PTY.
  const tRef = useRef(t);
  tRef.current = t;
  const containerRef = useRef<HTMLDivElement>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const readyRef = useRef(false);
  const readyAtRef = useRef(0);
  const outputSeenRef = useRef(false);
  const lastOutputAtRef = useRef(0);
  const pendingInjectRef = useRef<{ command: string; run: boolean } | null>(null);
  const queuedInput = useRef('');
  // Connection state controls the tab's status dot and reconnect notice.
  const [status, setStatus] = useState<'connected' | 'reconnecting' | 'closed'>('reconnecting');
  const statusRef = useRef(status);
  statusRef.current = status;
  useEffect(() => { onStatus(status); }, [onStatus, status]);
  // Modifier state is shared by physical typing and accessory keys.
  const [modifiers, setModifiers] = useState<Modifiers>({ ctrl: 'off', alt: 'off' });
  const modifiersRef = useRef(modifiers);
  modifiersRef.current = modifiers;
  // Search text is retained while navigating results in this tab.
  const [query, setQuery] = useState('');
  // Pending text waits for explicit approval before xterm sends it to the PTY.
  const [pendingPaste, setPendingPaste] = useState<{ text: string; run: boolean } | null>(null);
  // Pointer mode is fixed for this mount so desktop selection stays on xterm's normal path.
  const [touchInput] = useState(() => window.matchMedia?.('(pointer: coarse)').matches ?? false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const send = useCallback((data: string) => {
    if (!data) return;
    if (readyRef.current && socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({ type: 'input', data }));
      return;
    }
    // Bound memory during disconnects, keeping the most recent input.
    queuedInput.current = (queuedInput.current + data).slice(-65536);
  }, []);
  const applyInput = useCallback((key: string, source: 'accessory' | 'typed') => {
    const current = modifiersRef.current;
    if (source === 'typed' && current.ctrl === 'off' && current.alt === 'off') {
      send(key);
      return;
    }
    const result = terminalInput(key, current, source);
    modifiersRef.current = result.modifiers;
    setModifiers(result.modifiers);
    send(result.data);
  }, [send]);
  const sendKey = useCallback((key: string) => applyInput(key, 'accessory'), [applyInput]);
  const sendTyped = useCallback((data: string) => applyInput(data, 'typed'), [applyInput]);
  const { terminalRef, searchRef } = useXterm(containerRef, {
    onInput: sendTyped,
    fontSize,
    enforceMinCols: !touchInput,
    onResize: (cols, rows) => { if (socketRef.current?.readyState === WebSocket.OPEN) socketRef.current.send(JSON.stringify({ type: 'resize', cols, rows })); },
    onTitle,
  });

  useTerminalTouchScroll(containerRef, terminalRef, touchInput);
  useTouchCaretAlignment(terminalRef, touchInput);

  const injectTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Text typed before a fresh shell draws its prompt is echoed by the tty and again by the
  // line editor, so an injected command waits until output has been quiet for 300 ms
  // (or 4 s after ready for a silent shell). Polls only while a command is waiting.
  const flushInject = useCallback(() => {
    clearTimeout(injectTimerRef.current);
    injectTimerRef.current = undefined;
    const pending = pendingInjectRef.current;
    if (!pending) return;
    const now = Date.now();
    const settled = readyRef.current && ((outputSeenRef.current && now - lastOutputAtRef.current >= 300) || now - readyAtRef.current >= 4000);
    if (!settled) { injectTimerRef.current = setTimeout(flushInject, 100); return; }
    pendingInjectRef.current = null;
    if (pastedLineCount(pending.command) > 1) setPendingPaste({ text: pending.command, run: pending.run });
    else { send(pending.command); if (pending.run) send('\r'); }
    terminalRef.current?.focus();
  }, [send, terminalRef]);
  useEffect(() => () => { clearTimeout(injectTimerRef.current); pendingInjectRef.current = null; }, []);

  useEffect(() => {
    let stopped = false;
    let terminalExited = false;
    let attempt = 0;
    let connectionCount = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const connect = () => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const token = getStoredAuthToken();
      if (!token) {
        setStatus('closed');
        terminalRef.current?.writeln(tRef.current('terminal.authUnavailable'));
        return;
      }
      const url = `${protocol}//${window.location.host}/shell${token ? `?token=${encodeURIComponent(token)}` : ''}`;
      // The server replays the retained PTY buffer on every reattach, so a reconnection clears
      // this xterm once its first frame arrives (not earlier: a failed retry keeps the old screen).
      let resetOnFirstFrame = connectionCount++ > 0;
      readyRef.current = false;
      readyAtRef.current = 0;
      outputSeenRef.current = false;
      lastOutputAtRef.current = 0;
      const ws = new WebSocket(url);
      socketRef.current = ws;
      ws.onopen = () => {
        attempt = 0;
        ws.send(JSON.stringify({ type: 'init', projectPath, terminalId, cols: terminalRef.current?.cols ?? 80, rows: terminalRef.current?.rows ?? 24 }));
      };
      ws.onmessage = (event) => {
        try {
          const frame = JSON.parse(event.data) as { type: string; data?: string; message?: string };
          if (resetOnFirstFrame) { resetOnFirstFrame = false; terminalRef.current?.reset(); }
          if (frame.type === 'ready') {
            readyRef.current = true;
            readyAtRef.current = Date.now();
            setStatus('connected');
            ws.send(JSON.stringify({ type: 'resize', cols: terminalRef.current?.cols ?? 80, rows: terminalRef.current?.rows ?? 24 }));
            if (queuedInput.current) {
              ws.send(JSON.stringify({ type: 'input', data: queuedInput.current }));
              queuedInput.current = '';
            }
          }
          if (frame.type === 'output') { outputSeenRef.current = true; lastOutputAtRef.current = Date.now(); if (frame.data) terminalRef.current?.write(frame.data); }
          if (frame.type === 'error') { terminalRef.current?.writeln(`\r\n${frame.message ?? tRef.current('terminal.terminalError')}`); terminalExited = true; setStatus('closed'); ws.close(); }
          if (frame.type === 'exit') { terminalExited = true; setStatus('closed'); ws.close(); }
        } catch { /* Ignore malformed frames. */ }
      };
      ws.onclose = () => {
        if (stopped || socketRef.current !== ws) return;
        socketRef.current = null;
        readyRef.current = false;
        if (terminalExited) return;
        setStatus('reconnecting');
        timer = setTimeout(connect, Math.min(1000 * 2 ** attempt++, 10000));
      };
    };
    connect();
    onKillReady(() => {
      if (socketRef.current?.readyState === WebSocket.OPEN) socketRef.current.send(JSON.stringify({ type: 'kill' }));
    });
    return () => { stopped = true; readyRef.current = false; clearTimeout(timer); socketRef.current?.close(); onKillReady(() => undefined); };
  }, [projectPath, terminalId]);

  const paste = useCallback((text: string) => {
    if (pastedLineCount(text) > 1) setPendingPaste({ text, run: false });
    else terminalRef.current?.paste(text);
  }, [terminalRef]);
  const copy = useCallback(() => {
    const selection = terminalRef.current?.getSelection();
    if (selection) void copyTextToClipboard(selection);
    terminalRef.current?.clearSelection();
  }, [terminalRef]);
  const requestPaste = useCallback(async () => {
    if (typeof navigator.clipboard?.readText === 'function') {
      try {
        paste(await navigator.clipboard.readText());
        return;
      } catch { /* A denied clipboard read leaves native paste available in xterm. */ }
    }
    terminalRef.current?.focus();
  }, [paste, terminalRef]);
  useEffect(() => { onActionsReady({ input: send, paste, inject: (command, run) => { pendingInjectRef.current = { command, run }; flushInject(); }, isBusy: () => statusRef.current === 'closed' || terminalRef.current?.buffer.active.type === 'alternate', copy, requestPaste: () => { void requestPaste(); }, focus: () => terminalRef.current?.focus() }); }, [onActionsReady, send, paste, copy, requestPaste, terminalRef, flushInject]);
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    // Every paste is handled here instead of by xterm. xterm forwards the text but does not
    // cancel the browser default, so the text would also land in its helper textarea: visible
    // on touch (where that textarea covers the screen) and re-sent by IMEs such as Vietnamese
    // Telex that read the field. `paste` sends it once via xterm, which also clears the field.
    const guard = (event: ClipboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const text = event.clipboardData?.getData('text/plain');
      if (text) paste(text);
    };
    container.addEventListener('paste', guard, true);
    return () => container.removeEventListener('paste', guard, true);
  }, [paste]);
  useEffect(() => { if (active && !searchOpen) { terminalRef.current?.focus(); } }, [active, searchOpen, terminalRef]);
  useEffect(() => { if (searchOpen && active) searchInputRef.current?.focus(); }, [searchOpen, active]);
  useEffect(() => { if (!searchOpen) { searchRef.current?.clearDecorations(); terminalRef.current?.clearSelection(); } }, [searchOpen, searchRef, terminalRef]);
  const searchOptions = {
    decorations: {
      matchBackground: '#26635F', activeMatchBackground: '#4FD1C5',
      matchOverviewRuler: '#4FD1C5', activeMatchColorOverviewRuler: '#4FD1C5',
    },
  };
  const find = (previous: boolean, value = query) => {
    if (!value) { searchRef.current?.clearDecorations(); return; }
    if (previous) searchRef.current?.findPrevious(value, searchOptions);
    else searchRef.current?.findNext(value, searchOptions);
  };
  const hideKeyboard = () => terminalRef.current?.element?.querySelector<HTMLTextAreaElement>('.xterm-helper-textarea')?.blur();

  return (
    <div className={`${active ? 'flex' : 'hidden'} relative h-full min-h-0 flex-col bg-[#141729] p-3`}>
      {status === 'reconnecting' && <span className="absolute right-5 top-4 z-10 rounded-full border border-[#262B40] bg-[#0F1222] px-3 py-1 text-xs text-[#8A93A8]">{t('terminal.reconnecting')}</span>}
      {searchOpen && (
        <div className="absolute right-4 top-3 z-20 flex max-w-[calc(100%-2rem)] items-center gap-1 rounded-lg border border-[#262B40] bg-[#0F1222] p-1 shadow-lg">
          <input ref={searchInputRef} aria-label={t('terminal.searchText')} placeholder={t('terminal.findPlaceholder')} value={query}
            onChange={(event) => { setQuery(event.target.value); find(false, event.target.value); }}
            onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onCloseSearch(); } else if (event.key === 'Enter') { event.preventDefault(); find(event.shiftKey); } }}
            className="min-w-0 w-40 bg-transparent px-2 text-sm text-[#E6E9F0] outline-hidden placeholder:text-[#8A93A8]" />
          <button type="button" aria-label={t('terminal.previousMatch')} className="p-1 text-[#8A93A8]" onClick={() => find(true)}><ChevronUp size={16} /></button>
          <button type="button" aria-label={t('terminal.nextMatch')} className="p-1 text-[#8A93A8]" onClick={() => find(false)}><ChevronDown size={16} /></button>
          <button type="button" aria-label={t('terminal.closeSearch')} className="p-1 text-[#8A93A8]" onClick={onCloseSearch}><X size={16} /></button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden">
        <div ref={containerRef} className={`h-full overflow-hidden${touchInput ? ' terminal-touch-input' : ''}`} />
      </div>
      {pendingPaste !== null && <div role="dialog" aria-label={t('terminal.confirmPasteTitle', { count: pastedLineCount(pendingPaste.text) })} className="absolute bottom-14 left-3 right-3 z-30 rounded-lg border border-[#4FD1C5] bg-[#0F1222] p-3 shadow-xl">
        <strong>{t('terminal.confirmPasteTitle', { count: pastedLineCount(pendingPaste.text) })}</strong>
        <pre className="my-2 max-h-24 overflow-auto whitespace-pre-wrap break-all text-xs text-[#8A93A8]">{pendingPaste.text.slice(0, 500)}</pre>
        <div className="flex justify-end gap-2"><button type="button" onClick={() => setPendingPaste(null)}>{t('terminal.cancel')}</button><button type="button" className="rounded bg-[#4FD1C5] px-2 text-[#0F1222]" onClick={() => { terminalRef.current?.paste(pendingPaste.text); if (pendingPaste.run) send('\r'); setPendingPaste(null); terminalRef.current?.focus(); }}>{t('terminal.paste')}</button></div>
      </div>}
      {commandBarVisible && <TerminalCommandBar projectPath={projectPath} onRun={(command) => send(command + '\r')} onEscape={() => terminalRef.current?.focus()} />}
      <TerminalAccessories modifiers={modifiers} onModifier={(key) => setModifiers((current) => {
        const next = { ...current, [key]: toggleModifier(current[key]) };
        modifiersRef.current = next;
        return next;
      })} onKey={sendKey} onCopy={copy} onPaste={() => { void requestPaste(); }} onHide={hideKeyboard} onFontSize={(delta) => onFontSize((size) => Math.max(10, Math.min(22, size + delta)))} />
      <span className="sr-only" data-terminal-status={terminalId}>{status}</span>
    </div>
  );
}
