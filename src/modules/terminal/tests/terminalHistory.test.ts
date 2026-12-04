import { beforeEach, describe, expect, it } from 'vitest';

import { appendTerminalHistory, loadTerminalHistory } from '@/modules/terminal/utils/terminalHistory';

describe('terminal command history', () => {
  beforeEach(() => localStorage.clear());
  it('stores commands per project, removes consecutive duplicates, and caps at 100', () => {
    let history: string[] = [];
    history = appendTerminalHistory('/one', history, 'pwd');
    history = appendTerminalHistory('/one', history, 'pwd');
    expect(history).toEqual(['pwd']);
    expect(loadTerminalHistory('/two')).toEqual([]);
    for (let index = 0; index < 105; index++) history = appendTerminalHistory('/one', history, `command-${index}`);
    expect(loadTerminalHistory('/one')).toHaveLength(100);
    expect(loadTerminalHistory('/one').at(-1)).toBe('command-104');
  });
});
