import { projectsDb } from '@/modules/database/index.js';
import { createShellExecRouter } from './shell-exec.routes.js';

/** Supplies project resolution to the shell-exec route; consumed by server/index.ts. */
export function createShellExecModule() {
  return createShellExecRouter({ resolveProjectPathById: (projectId) => projectsDb.getProjectPathById(projectId) });
}
