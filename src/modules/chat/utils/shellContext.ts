import type { PendingShellContext } from '@/shared/types';

/** Removes shell prompts from console snippets before inserting them before execution. */
export function stripConsolePrompts(input: string): string {
  const lines = input.split('\n');
  if (!lines.some((line) => /^\s*\$ /.test(line))) return input.trim();
  const commands: string[] = [];
  let continuing = false;
  for (const line of lines) {
    const prompted = /^\s*\$ /.test(line);
    if (prompted || continuing) {
      const command = prompted ? line.replace(/^\s*\$ /, '') : line;
      commands.push(command);
      continuing = command.endsWith('\\');
    } else {
      continuing = false;
    }
  }
  return commands.join('\n').trim();
}

/** Prepends completed commands to a user prompt, trimming oldest output first to fit the context budget. */
export function formatShellContext(items: PendingShellContext[], userText: string, limit = 40_000): string {
  if (items.length === 0) return userText;
  const commandBlocks = items.map(({ command, result }) => {
    const safeCommand = command.replace(/```/g, '` ` `');
    const output = result.output.replace(/```/g, '` ` `');
    const status = result.timedOut ? '[timed out after 120s]' : `[exit ${result.exitCode ?? 'unknown'}]`;
    return { prefix: `\`\`\`console\n$ ${safeCommand}\n`, output, suffix: `\n${status}\n\`\`\`` };
  });
  const header = 'I ran these commands in the project directory:\n\n';
  const footer = userText.trim() ? `\n\n---\n\n${userText}` : '';
  let length = header.length + (items.length - 1) * 2
    + commandBlocks.reduce((sum, block) => sum + block.prefix.length + block.output.length + block.suffix.length, 0);
  for (const block of commandBlocks) {
    if (length <= limit) break;
    const marker = '… [older chars truncated] …\n';
    const remove = Math.min(block.output.length, length - limit + marker.length);
    if (remove) {
      block.output = marker + block.output.slice(remove);
      length += marker.length - remove;
    }
  }
  while (length > limit && commandBlocks.length > 1) {
    const removed = commandBlocks.shift()!;
    length -= removed.prefix.length + removed.output.length + removed.suffix.length + 2;
  }
  return header + commandBlocks.map(({ prefix, output, suffix }) => prefix + output + suffix).join('\n\n') + footer;
}
