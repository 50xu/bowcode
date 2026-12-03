import path from "node:path";
import type * as fsPromises from "node:fs/promises";
import { LinearError } from "./linear-error.js";

type PrdIssue = {
  title: string;
  description?: string;
  priority?: number;
  children?: Array<{ title: string; description?: string; priority?: number }>;
};
type PrdDependencies = {
  fs: Pick<
    typeof fsPromises,
    "readFile" | "writeFile" | "mkdir" | "readdir" | "stat"
  >;
  projectPath(projectId: string): string | null;
  ensureLinked?(projectId: string): void;
  createIssue(
    userId: number,
    projectId: string,
    input: Record<string, unknown>,
  ): Promise<{ id: string; identifier: string; title: string; url: string }>;
};
const VALID_PRD_NAME = /^[a-zA-Z0-9][a-zA-Z0-9._ -]{0,199}\.(md|txt)$/i;

/** Used by Linear routes for safe PRD storage and issue import. */
export function createLinearPrdService(deps: PrdDependencies) {
  function safeName(name: string) {
    if (!VALID_PRD_NAME.test(name) || name.includes("..")) {
      throw new LinearError("Invalid PRD filename", 400);
    }
    return name;
  }
  function directories(projectId: string) {
    const root = deps.projectPath(projectId);
    if (!root) throw new LinearError("Project not found", 404);
    return {
      current: path.join(root, ".bowcode", "prd"),
      legacy: path.join(root, ".taskmaster", "docs"),
    };
  }
  async function entries(directory: string, legacy: boolean) {
    try {
      const names = await deps.fs.readdir(directory);
      const files = await Promise.all(
        names
          .filter((name) => VALID_PRD_NAME.test(name) && !name.includes(".."))
          .map(async (name) => {
            const stat = await deps.fs.stat(path.join(directory, name));
            return stat.isFile()
              ? {
                  name,
                  size: stat.size,
                  modified: stat.mtime.toISOString(),
                  legacy,
                }
              : null;
          }),
      );
      return files.filter((item) => item !== null);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }
  function validateIssue(value: unknown): PrdIssue {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new LinearError("Invalid issue", 400);
    }
    const issue = value as Record<string, unknown>;
    if (
      typeof issue.title !== "string" ||
      !issue.title.trim() ||
      issue.title.length > 255 ||
      (issue.description !== undefined &&
        typeof issue.description !== "string") ||
      (issue.priority !== undefined &&
        (!Number.isInteger(issue.priority) ||
          Number(issue.priority) < 0 ||
          Number(issue.priority) > 4)) ||
      Object.keys(issue).some(
        (key) =>
          !["title", "description", "priority", "children"].includes(key),
      )
    ) {
      throw new LinearError("Invalid issue", 400);
    }
    return issue as PrdIssue;
  }
  return {
    async list(projectId: string) {
      const { current, legacy } = directories(projectId);
      const newFiles = await entries(current, false);
      const oldFiles = await entries(legacy, true);
      return [
        ...newFiles,
        ...oldFiles.filter(
          (item) => !newFiles.some((file) => file.name === item.name),
        ),
      ];
    },
    async read(projectId: string, name: string) {
      safeName(name);
      const { current, legacy } = directories(projectId);
      try {
        return {
          fileName: name,
          content: await deps.fs.readFile(path.join(current, name), "utf8"),
          legacy: false,
        };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      try {
        return {
          fileName: name,
          content: await deps.fs.readFile(path.join(legacy, name), "utf8"),
          legacy: true,
        };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT")
          throw new LinearError("PRD not found", 404);
        throw error;
      }
    },
    async save(projectId: string, name: string, content: string) {
      safeName(name);
      if (
        typeof content !== "string" ||
        Buffer.byteLength(content, "utf8") > 1024 * 1024
      ) {
        throw new LinearError("PRD exceeds 1 MB", 400);
      }
      const { current } = directories(projectId);
      await deps.fs.mkdir(current, { recursive: true });
      await deps.fs.writeFile(path.join(current, name), content, "utf8");
      return { fileName: name, content };
    },
    async importIssues(userId: number, projectId: string, name: string) {
      safeName(name);
      deps.ensureLinked?.(projectId);
      const { current } = directories(projectId);
      let parsed: unknown;
      try {
        const jsonName = name.replace(/\.(md|txt)$/i, ".issues.json");
        parsed = JSON.parse(
          await deps.fs.readFile(path.join(current, jsonName), "utf8"),
        );
      } catch {
        throw new LinearError("Issues JSON not found or invalid", 400);
      }
      if (
        !parsed ||
        typeof parsed !== "object" ||
        Array.isArray(parsed) ||
        Object.keys(parsed).some((key) => key !== "issues") ||
        !Array.isArray((parsed as { issues?: unknown }).issues)
      ) {
        throw new LinearError("Invalid issues JSON", 400);
      }
      const issues = (parsed as { issues: unknown[] }).issues;
      if (issues.length > 200) throw new LinearError("Too many issues", 400);
      const validated = issues.map((issue) => {
        const parent = validateIssue(issue);
        if (parent.children !== undefined && !Array.isArray(parent.children)) {
          throw new LinearError("Invalid children", 400);
        }
        const children =
          parent.children?.map((child) => {
            const item = validateIssue(child);
            if (item.children !== undefined)
              throw new LinearError("Nested children are not supported", 400);
            return item;
          }) ?? [];
        return { parent, children };
      });
      if (
        validated.reduce((count, item) => count + 1 + item.children.length, 0) >
        200
      ) {
        throw new LinearError("Too many issues", 400);
      }
      const created: Array<{ identifier: string; url: string; title: string }> =
        [];
      const errors: string[] = [];
      for (const item of validated) {
        try {
          const { children: _children, ...parentInput } = item.parent;
          const parent = await deps.createIssue(userId, projectId, parentInput);
          created.push({
            identifier: parent.identifier,
            url: parent.url,
            title: parent.title,
          });
          for (const child of item.children) {
            try {
              const issue = await deps.createIssue(userId, projectId, {
                ...child,
                parentId: parent.id,
              });
              created.push({
                identifier: issue.identifier,
                url: issue.url,
                title: issue.title,
              });
            } catch {
              errors.push(`Could not create child issue: ${child.title}`);
            }
          }
        } catch {
          errors.push(`Could not create issue: ${item.parent.title}`);
        }
      }
      return { created, errors };
    },
  };
}
