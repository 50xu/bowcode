import { createContext } from 'react';

/** Whether shell code blocks rendered below offer Run / Open in terminal; only the assistant's settled reply text turns it on. */
export const CommandActionsContext = createContext(false);
