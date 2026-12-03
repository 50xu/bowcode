import type { ProjectLinearLink } from '@/modules/database/index.js';
import type { createLinearClient } from './linear-client.service.js';
import { LinearError } from './linear-error.js';

type Query = ReturnType<typeof createLinearClient>;
type Links = {
  get(projectId: string): ProjectLinearLink | null;
  upsert(input: Omit<ProjectLinearLink, 'updatedAt'>): ProjectLinearLink;
  delete(projectId: string): void;
};
type IssueNode = {
  id: string;
  identifier: string;
  title: string;
  description: string | null;
  url: string;
  priority: number;
  priorityLabel: string;
  estimate: number | null;
  state: { id: string; name: string; type: string; color: string };
  assignee: { id: string; name: string; avatarUrl: string | null } | null;
  labels: { nodes: Array<{ id: string; name: string; color: string }> } | null;
  parent: { id: string } | null;
  children: { nodes: Array<{ id: string }> } | null;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  canceledAt: string | null;
  sortOrder: number;
  archivedAt: string | null;
};
type IssueResult = {
  id: string;
  identifier: string;
  title: string;
  url: string;
};

const TEAMS_QUERY = `
  query {
    teams { nodes { id key name } }
  }
`;
const PROJECTS_QUERY = `
  query($id: String!) {
    team(id: $id) { projects { nodes { id name state } } }
  }
`;
const STATES_QUERY = `
  query($id: String!) {
    team(id: $id) { states { nodes { id name type color position } } }
  }
`;
const MEMBERS_QUERY = `
  query($id: String!) {
    team(id: $id) { members { nodes { id name displayName avatarUrl } } }
  }
`;
const ISSUES_QUERY = `
  query($filter: IssueFilter!, $after: String) {
    issues(filter: $filter, first: 100, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id identifier title description url priority priorityLabel estimate
        state { id name type color }
        assignee { id name avatarUrl }
        labels { nodes { id name color } }
        parent { id }
        children { nodes { id } }
        dueDate createdAt updatedAt completedAt canceledAt sortOrder archivedAt
      }
    }
  }
`;
const CREATE_ISSUE_MUTATION = `
  mutation($input: IssueCreateInput!) {
    issueCreate(input: $input) { success issue { id identifier title url } }
  }
`;
const UPDATE_ISSUE_MUTATION = `
  mutation($id: String!, $input: IssueUpdateInput!) {
    issueUpdate(id: $id, input: $input) { success issue { id identifier title url } }
  }
`;

/** Used by Linear routes to list teams, link projects, and manage issues. */
export function createLinearIssuesService(deps: {
  query: Query;
  links: Links;
  projectExists(projectId: string): boolean;
}) {
  function link(projectId: string) {
    if (!deps.projectExists(projectId))
      throw new LinearError('Project not found', 404);
    return deps.links.get(projectId);
  }
  function requiredLink(projectId: string) {
    const value = link(projectId);
    if (!value)
      throw new LinearError(
        'Project is not linked to Linear',
        409,
        'PROJECT_NOT_LINKED',
      );
    return value;
  }
  return {
    getLink: link,
    deleteLink(projectId: string) {
      link(projectId);
      deps.links.delete(projectId);
    },
    async teams(userId: number) {
      const data = await deps.query<{
        teams: { nodes: Array<{ id: string; key: string; name: string }> };
      }>(userId, TEAMS_QUERY);
      return data.teams.nodes;
    },
    async projects(userId: number, teamId: string) {
      const data = await deps.query<{
        team: {
          projects: {
            nodes: Array<{ id: string; name: string; state: string }>;
          };
        };
      }>(userId, PROJECTS_QUERY, { id: teamId });
      return data.team.projects.nodes;
    },
    async states(userId: number, teamId: string) {
      const data = await deps.query<{
        team: {
          states: {
            nodes: Array<{
              id: string;
              name: string;
              type: string;
              color: string;
              position: number;
            }>;
          };
        };
      }>(userId, STATES_QUERY, { id: teamId });
      return data.team.states.nodes;
    },
    async members(userId: number, teamId: string) {
      const data = await deps.query<{
        team: {
          members: {
            nodes: Array<{
              id: string;
              name: string;
              displayName: string;
              avatarUrl: string | null;
            }>;
          };
        };
      }>(userId, MEMBERS_QUERY, { id: teamId });
      return data.team.members.nodes;
    },
    async putLink(
      userId: number,
      projectId: string,
      teamId: string,
      linearProjectId?: string,
    ) {
      link(projectId);
      const team = (await this.teams(userId)).find(
        (item) => item.id === teamId,
      );
      if (!team) throw new LinearError('Linear team not found', 404);
      const project = linearProjectId
        ? (await this.projects(userId, teamId)).find(
            (item) => item.id === linearProjectId,
          )
        : null;
      if (linearProjectId && !project)
        throw new LinearError('Linear project not found in team', 404);
      return deps.links.upsert({
        projectId,
        teamId: team.id,
        teamKey: team.key,
        teamName: team.name,
        linearProjectId: project?.id ?? null,
        linearProjectName: project?.name ?? null,
      });
    },
    async issues(userId: number, projectId: string) {
      const selected = requiredLink(projectId);
      const result: Array<Record<string, unknown>> = [];
      let cursor: string | null = null;
      let fetched = 0;
      do {
        const data: {
          issues: {
            nodes: IssueNode[];
            pageInfo: { hasNextPage: boolean; endCursor: string | null };
          };
        } = await deps.query(userId, ISSUES_QUERY, {
          filter: {
            team: { id: { eq: selected.teamId } },
            ...(selected.linearProjectId
              ? { project: { id: { eq: selected.linearProjectId } } }
              : {}),
          },
          after: cursor,
        });
        fetched += data.issues.nodes.length;
        const cutoff = Date.now() - 14 * 86400_000;
        for (const issue of data.issues.nodes) {
          const completedOrCanceled = ['completed', 'canceled'].includes(
            issue.state?.type,
          );
          const closedAt =
            issue.state?.type === 'completed'
              ? (issue.completedAt ?? issue.updatedAt)
              : (issue.canceledAt ?? issue.updatedAt);
          if (
            issue.archivedAt ||
            (completedOrCanceled && Date.parse(closedAt) < cutoff)
          )
            continue;
          result.push({
            id: issue.id,
            identifier: issue.identifier,
            title: issue.title,
            description: issue.description,
            url: issue.url,
            priority: issue.priority,
            priorityLabel: issue.priorityLabel,
            estimate: issue.estimate,
            state: issue.state,
            assignee: issue.assignee,
            labels: issue.labels?.nodes ?? [],
            parentId: issue.parent?.id ?? null,
            children: issue.children?.nodes?.map((child) => child.id) ?? [],
            dueDate: issue.dueDate,
            createdAt: issue.createdAt,
            updatedAt: issue.updatedAt,
            sortOrder: issue.sortOrder,
          });
        }
        cursor =
          data.issues.pageInfo.hasNextPage && fetched < 500
            ? data.issues.pageInfo.endCursor
            : null;
      } while (cursor);
      return result.slice(0, 500);
    },
    async createIssue(
      userId: number,
      projectId: string,
      input: Record<string, unknown>,
    ) {
      const selected = requiredLink(projectId);
      const data = await deps.query<{
        issueCreate: { success: boolean; issue: IssueResult };
      }>(userId, CREATE_ISSUE_MUTATION, {
        input: {
          ...input,
          teamId: selected.teamId,
          ...(selected.linearProjectId
            ? { projectId: selected.linearProjectId }
            : {}),
        },
      });
      if (!data.issueCreate.success)
        throw new LinearError(
          'Linear issue creation failed',
          502,
          'LINEAR_API_ERROR',
        );
      return data.issueCreate.issue;
    },
    async updateIssue(
      userId: number,
      projectId: string,
      issueId: string,
      input: Record<string, unknown>,
    ) {
      requiredLink(projectId);
      const data = await deps.query<{
        issueUpdate: { success: boolean; issue: IssueResult };
      }>(userId, UPDATE_ISSUE_MUTATION, { id: issueId, input });
      if (!data.issueUpdate.success)
        throw new LinearError(
          'Linear issue update failed',
          502,
          'LINEAR_API_ERROR',
        );
      return data.issueUpdate.issue;
    },
  };
}
