import { describe, expect, it } from 'vitest';
import { formatShellContext, stripConsolePrompts } from '@/modules/chat/utils/shellContext';

describe('shell context helpers', () => {
  it('strips console prompts per line', () => {
    expect(stripConsolePrompts('$ pwd\n$ echo ok\nresult')).toBe('pwd\necho ok');
  });

  it('drops output lines from prompted blocks', () => {
    expect(stripConsolePrompts('$ npm test\n> bowcode@1.0 test\nok')).toBe('npm test');
  });

  it('keeps backslash continuations directly after a command', () => {
    expect(stripConsolePrompts(['output', '  $ echo \\', '  hello \\', '  world', 'result'].join('\n')))
      .toBe(['echo \\', '  hello \\', '  world'].join('\n'));
  });

  it('leaves blocks without prompts unchanged', () => {
    expect(stripConsolePrompts('ls\npwd')).toBe('ls\npwd');
  });

  it('formats and truncates oldest command output', () => {
    const items = [
      { id: 'a', command: 'first', result: { exitCode: 0, signal: null, output: 'a'.repeat(100), truncated: false, timedOut: false, durationMs: 1 } },
      { id: 'b', command: 'second', result: { exitCode: 1, signal: null, output: 'tail', truncated: false, timedOut: false, durationMs: 1 } },
    ];
    const context = formatShellContext(items, 'Help', 180);
    expect(context).toContain('```console\n$ first');
    expect(context).toContain('```console\n$ second\ntail\n[exit 1]');
    expect(context).toContain('older chars truncated');
    expect(context).toContain('---\n\nHelp');
  });
});
