import { describe, expect, it } from 'vitest';

import { pastedLineCount, terminalShortcut } from '@/modules/terminal/utils/terminalShortcuts';

const event = (key: string, overrides: Partial<KeyboardEvent> = {}) => ({ type: 'keydown', key, ctrlKey: true, shiftKey: false, metaKey: false, altKey: false, ...overrides });

describe('terminal shortcuts', () => {
  it('lets browser paste handle Ctrl+V and Ctrl+Shift+V on non-Mac', () => {
    expect(terminalShortcut(event('v'), false, false)).toBe('paste');
    expect(terminalShortcut(event('V', { shiftKey: true }), false, false)).toBe('paste');
    expect(terminalShortcut(event('v'), true, false)).toBeNull();
  });
  it('copies a selection on Ctrl+C and reserves Ctrl+Shift+C', () => {
    expect(terminalShortcut(event('c'), false, true)).toBe('copy');
    expect(terminalShortcut(event('c'), false, false)).toBeNull();
    expect(terminalShortcut(event('c', { shiftKey: true }), false, false)).toBe('copy');
    expect(terminalShortcut(event('c', { type: 'keyup' }), false, true)).toBeNull();
  });
  it('ignores one trailing newline when counting pasted lines', () => {
    expect(pastedLineCount('one\n')).toBe(1);
    expect(pastedLineCount('one\ntwo\n')).toBe(2);
    expect(pastedLineCount('one\r\ntwo\r\n')).toBe(2);
  });
});
