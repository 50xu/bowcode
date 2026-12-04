/** Loads one project's command history, tolerating unavailable storage. */
export function loadTerminalHistory(projectPath: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(`terminal:history:${projectPath}`) ?? '[]');
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').slice(-100) : [];
  } catch { return []; }
}

/** Adds a command without consecutive duplicates and caps retained history. */
export function appendTerminalHistory(projectPath: string, history: string[], command: string): string[] {
  const next = history.at(-1) === command ? history : [...history, command].slice(-100);
  try { localStorage.setItem(`terminal:history:${projectPath}`, JSON.stringify(next)); } catch { /* Storage may be unavailable. */ }
  return next;
}
