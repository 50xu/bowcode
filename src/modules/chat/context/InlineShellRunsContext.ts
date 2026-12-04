import { createContext, useContext } from 'react';
import type { InlineShellRun } from '@/shared/types';

type InlineShellRuns = {
  getRun: (command: string) => InlineShellRun | undefined;
  run: (command: string) => void;
  cancel: (command: string) => void;
  isPending: (command: string) => boolean;
};

/** Gives command displays access to the active chat's local shell runs. */
export const InlineShellRunsContext = createContext<InlineShellRuns | null>(null);

/** Reads inline run actions and results from the chat transcript's owner. */
export function useInlineShellRunsContext(): InlineShellRuns | null {
  return useContext(InlineShellRunsContext);
}
