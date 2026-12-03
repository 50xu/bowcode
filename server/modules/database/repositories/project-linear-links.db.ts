import { getConnection } from "@/modules/database/connection.js";

/** A project's linked Linear team and optional Linear project, persisted by the database module. */
export type ProjectLinearLink = {
  projectId: string;
  teamId: string;
  teamKey: string;
  teamName: string;
  linearProjectId: string | null;
  linearProjectName: string | null;
  updatedAt: string;
};

const SELECT = `
  SELECT project_id AS projectId, team_id AS teamId, team_key AS teamKey,
    team_name AS teamName, linear_project_id AS linearProjectId,
    linear_project_name AS linearProjectName, updated_at AS updatedAt
  FROM project_linear_links
`;

/** Used by the Linear module to persist and resolve project links. */
export const projectLinearLinksDb = {
  get(projectId: string): ProjectLinearLink | null {
    return (
      (getConnection()
        .prepare(`${SELECT} WHERE project_id = ?`)
        .get(projectId) as ProjectLinearLink | undefined) ?? null
    );
  },
  upsert(input: Omit<ProjectLinearLink, "updatedAt">): ProjectLinearLink {
    getConnection()
      .prepare(
        `
      INSERT INTO project_linear_links (
        project_id, team_id, team_key, team_name, linear_project_id, linear_project_name
      ) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id) DO UPDATE SET
        team_id = excluded.team_id,
        team_key = excluded.team_key,
        team_name = excluded.team_name,
        linear_project_id = excluded.linear_project_id,
        linear_project_name = excluded.linear_project_name,
        updated_at = CURRENT_TIMESTAMP
    `,
      )
      .run(
        input.projectId,
        input.teamId,
        input.teamKey,
        input.teamName,
        input.linearProjectId,
        input.linearProjectName,
      );
    return this.get(input.projectId)!;
  },
  delete(projectId: string): void {
    getConnection()
      .prepare("DELETE FROM project_linear_links WHERE project_id = ?")
      .run(projectId);
  },
};
