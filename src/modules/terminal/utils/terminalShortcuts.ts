type ShortcutEvent = Pick<KeyboardEvent, 'type' | 'key' | 'ctrlKey' | 'shiftKey' | 'metaKey' | 'altKey'>;

/** Decides which browser terminal shortcut needs handling outside xterm. */
export function terminalShortcut(event: ShortcutEvent, isMac: boolean, hasSelection: boolean): 'paste' | 'copy' | null {
  if (event.type !== 'keydown' || isMac || !event.ctrlKey || event.metaKey || event.altKey) return null;
  const key = event.key.toLowerCase();
  if (key === 'v') return 'paste';
  if (key === 'c' && (event.shiftKey || hasSelection)) return 'copy';
  return null;
}

/** Counts pasted lines after ignoring one final newline from a clipboard copy. */
export function pastedLineCount(text: string): number {
  const content = text.replace(/\r\n$|\n$|\r$/, '');
  return content.split(/\r\n|\n|\r/).length;
}
