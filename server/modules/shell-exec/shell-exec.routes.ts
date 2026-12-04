import path from 'node:path';
import express from 'express';
import { executeShellCommand } from './shell-exec.service.js';

type ShellExecDependencies = {
  resolveProjectPathById(projectId: string): string | null | Promise<string | null>;
  execute?: typeof executeShellCommand;
};

/** Parses shell execution requests for the shell-exec module. */
export function createShellExecRouter({ resolveProjectPathById, execute = executeShellCommand }: ShellExecDependencies): express.Router {
  const router = express.Router();
  router.post('/exec', async (req, res) => {
    const { projectId, command } = req.body || {};
    if (typeof projectId !== 'string' || !projectId.trim() || typeof command !== 'string' || !command.trim() || command.length > 10_000) {
      res.status(400).json({ error: 'A projectId and a command of at most 10000 characters are required' });
      return;
    }
    try {
      const projectPath = await resolveProjectPathById(projectId);
      if (!projectPath) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }
      if (projectPath.includes('\0') || !path.isAbsolute(projectPath) || path.parse(projectPath).root === path.resolve(projectPath)) {
        res.status(400).json({ error: 'Invalid project path' });
        return;
      }
      const abort = new AbortController();
      const onClose = () => { if (!res.writableEnded) abort.abort(); };
      res.once('close', onClose);
      // Request close also fires after the request body is read. Only an incomplete
      // request indicates a lost client here; response close covers later loss.
      req.once('close', () => { if (!req.complete && !res.writableEnded) abort.abort(); });
      const result = await execute({ cwd: path.resolve(projectPath), command, signal: abort.signal });
      res.removeListener('close', onClose);
      if (!res.destroyed) res.json(result);
    } catch (error) {
      if (!res.destroyed) res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });
  return router;
}
