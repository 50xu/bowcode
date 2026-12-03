import type { ProjectLinearLink } from '@/modules/database/index.js';
import path from 'node:path';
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
const ISSUE_FIELDS = `
  id identifier title description url priority priorityLabel estimate
  state { id name type color }
  assignee { id name avatarUrl }
  labels { nodes { id name color } }
  parent { id }
  children { nodes { id } }
  dueDate createdAt updatedAt completedAt canceledAt sortOrder archivedAt
`;

function mapIssue(issue: IssueNode) {
  return {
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
  };
}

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
      nodes { ${ISSUE_FIELDS} }
    }
  }
`;
const CREATE_ISSUE_MUTATION = `
  mutation($input: IssueCreateInput!) {
    issueCreate(input: $input) { success issue { ${ISSUE_FIELDS} } }
  }
`;
const UPDATE_ISSUE_MUTATION = `
  mutation($id: String!, $input: IssueUpdateInput!) {
    issueUpdate(id: $id, input: $input) { success issue { ${ISSUE_FIELDS} } }
  }
`;
const AGENT_ISSUE_QUERY = `query($id: String!) {
  issue(id: $id) {
    id identifier title description url priority
    team { id }
    state { id name type }
    assignee { id name }
    labels { nodes { id name } }
    parent { id identifier title }
    children { nodes { id identifier title } }
    comments(last: 20) { nodes { id body createdAt user { name } } }
  }
}`;
const AGENT_LIST_QUERY = `query($filter: IssueFilter!, $first: Int!) {
  issues(filter: $filter, first: $first) {
    nodes { id identifier title url priority state { name } assignee { name } }
  }
}`;
const VIEWER_QUERY = 'query { viewer { id } }';
const COMMENT_MUTATION = `mutation($input: CommentCreateInput!) {
  commentCreate(input: $input) { success comment { id body } }
}`;

/** Used by Linear routes to list teams, link projects, and manage issues. */
export function createLinearIssuesService(deps: {
  query: Query;
  links: Links;
  projectExists(projectId: string): boolean;
  projectPaths?: () => Array<{ project_id: string; project_path: string }>;
}) {
  function link(projectId: string) {
    if (!deps.projectExists(projectId)) throw new LinearError('Project not found', 404);
    return deps.links.get(projectId);
  }
  function requiredLink(projectId: string) {
    const value = link(projectId);
    if (!value) throw new LinearError('Project is not linked to Linear', 409, 'PROJECT_NOT_LINKED');
    return value;
  }
  function projectForCwd(cwd: string) {
    if (!cwd || !path.isAbsolute(cwd)) {
      throw new LinearError(
        'Pass your working directory as cwd and link this project in the Tasks tab.',
        400,
        'PROJECT_NOT_LINKED',
      );
    }
    const directory = path.resolve(cwd);
    const project = deps
      .projectPaths?.()
      .filter(
        (item) =>
          directory === path.resolve(item.project_path) ||
          directory.startsWith(`${path.resolve(item.project_path)}${path.sep}`),
      )
      .sort((left, right) => right.project_path.length - left.project_path.length)[0];
    if (!project || !deps.links.get(project.project_id)) {
      throw new LinearError(
        'Project is not linked to Linear. Open the Tasks tab in Bowcode to link it.',
        409,
        'PROJECT_NOT_LINKED',
      );
    }
    return project.project_id;
  }
  async function agentIssue(userId: number, id: string) {
    const data = await deps.query<{ issue: Record<string, unknown> | null }>(
      userId,
      AGENT_ISSUE_QUERY,
      { id },
    );
    if (!data.issue) throw new LinearError('Linear issue not found', 404);
    return data.issue;
  }
  async function resolveState(userId: number, teamId: string, name: string) {
    const state = (await service.states(userId, teamId)).find(
      (item) => item.name.toLowerCase() === name.toLowerCase(),
    );
    if (!state) throw new LinearError(`State "${name}" not found in this team`, 400);
    return state.id;
  }
  async function viewerId(userId: number) {
    const data = await deps.query<{ viewer: { id: string } }>(userId, VIEWER_QUERY);
    return data.viewer.id;
  }
  const service = {
    projectForCwd,
    async agentListIssues(
      userId: number,
      cwd: string,
      input: { query?: string; state?: string; assignee?: string; limit?: number },
    ) {
      const selected = requiredLink(projectForCwd(cwd));
      const filter: Record<string, unknown> = {
        team: { id: { eq: selected.teamId } },
        ...(selected.linearProjectId ? { project: { id: { eq: selected.linearProjectId } } } : {}),
      };
      if (input.query) filter.title = { containsIgnoreCase: input.query };
      if (input.state) filter.state = { name: { eqIgnoreCase: input.state } };
      if (input.assignee) {
        const id =
          input.assignee === 'me'
            ? await viewerId(userId)
            : (await service.members(userId, selected.teamId)).find(
                (member) =>
                  member.name.toLowerCase() === input.assignee!.toLowerCase() ||
                  member.displayName.toLowerCase() === input.assignee!.toLowerCase(),
              )?.id;
        if (!id) throw new LinearError(`Assignee "${input.assignee}" not found`, 400);
        filter.assignee = { id: { eq: id } };
      }
      const data = await deps.query<{ issues: { nodes: Array<Record<string, unknown>> } }>(
        userId,
        AGENT_LIST_QUERY,
        { filter, first: input.limit ?? 25 },
      );
      return data.issues.nodes.map(({ identifier, title, state, priority, assignee, url }) => ({
        identifier,
        title,
        state: (state as { name: string }).name,
        priority,
        assignee: (assignee as { name: string } | null)?.name ?? null,
        url,
      }));
    },
    agentGetIssue: agentIssue,
    async agentCreateIssue(
      userId: number,
      cwd: string,
      input: {
        title: string;
        description?: string;
        priority?: number;
        state?: string;
        parent?: string;
        labels?: string[];
      },
    ) {
      const projectId = projectForCwd(cwd);
      const selected = requiredLink(projectId);
      const data: Record<string, unknown> = {
        title: input.title,
        description: input.description,
        priority: input.priority,
      };
      if (input.state) data.stateId = await resolveState(userId, selected.teamId, input.state);
      if (input.parent) data.parentId = (await agentIssue(userId, input.parent)).id;
      if (input.labels?.length) {
        const labels = await deps.query<{
          team: { labels: { nodes: Array<{ id: string; name: string }> } };
        }>(userId, 'query($id: String!) { team(id: $id) { labels { nodes { id name } } } }', {
          id: selected.teamId,
        });
        data.labelIds = input.labels.map((name) => {
          const label = labels.team.labels.nodes.find(
            (item) => item.name.toLowerCase() === name.toLowerCase(),
          );
          if (!label) throw new LinearError(`Label "${name}" not found`, 400);
          return label.id;
        });
      }
      return service.createIssue(userId, projectId, data);
    },
    async agentUpdateIssue(
      userId: number,
      id: string,
      input: {
        title?: string;
        description?: string;
        state?: string;
        priority?: number;
        assignee?: string | null;
      },
    ) {
      const issue = await agentIssue(userId, id);
      const teamId = (issue.team as { id: string }).id;
      const data: Record<string, unknown> = {
        title: input.title,
        description: input.description,
        priority: input.priority,
      };
      if (input.state) data.stateId = await resolveState(userId, teamId, input.state);
      if (input.assignee !== undefined) {
        if (input.assignee === null) data.assigneeId = null;
        else if (input.assignee === 'me') data.assigneeId = await viewerId(userId);
        else {
          const member = (await service.members(userId, teamId)).find(
            (item) =>
              item.name.toLowerCase() === input.assignee!.toLowerCase() ||
              item.displayName.toLowerCase() === input.assignee!.toLowerCase(),
          );
          if (!member) throw new LinearError(`Assignee "${input.assignee}" not found`, 400);
          data.assigneeId = member.id;
        }
      }
      const result = await deps.query<{ issueUpdate: { success: boolean; issue: IssueNode } }>(
        userId,
        UPDATE_ISSUE_MUTATION,
        { id: issue.id, input: data },
      );
      if (!result.issueUpdate.success) throw new LinearError('Linear issue update failed', 502);
      return result.issueUpdate.issue;
    },
    async agentAddComment(userId: number, id: string, body: string) {
      const issue = await agentIssue(userId, id);
      const data = await deps.query<{
        commentCreate: { success: boolean; comment: { id: string; body: string } };
      }>(userId, COMMENT_MUTATION, { input: { issueId: issue.id, body } });
      if (!data.commentCreate.success) throw new LinearError('Linear comment creation failed', 502);
      return data.commentCreate.comment;
    },
    agentListStates(userId: number, cwd: string) {
      return service.states(userId, requiredLink(projectForCwd(cwd)).teamId);
    },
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
    async putLink(userId: number, projectId: string, teamId: string, linearProjectId?: string) {
      link(projectId);
      const team = (await this.teams(userId)).find((item) => item.id === teamId);
      if (!team) throw new LinearError('Linear team not found', 404);
      const project = linearProjectId
        ? (await this.projects(userId, teamId)).find((item) => item.id === linearProjectId)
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
          const completedOrCanceled = ['completed', 'canceled'].includes(issue.state?.type);
          const closedAt =
            issue.state?.type === 'completed'
              ? (issue.completedAt ?? issue.updatedAt)
              : (issue.canceledAt ?? issue.updatedAt);
          if (issue.archivedAt || (completedOrCanceled && Date.parse(closedAt) < cutoff)) continue;
          result.push(mapIssue(issue));
        }
        cursor =
          data.issues.pageInfo.hasNextPage && fetched < 500 ? data.issues.pageInfo.endCursor : null;
      } while (cursor);
      return result.slice(0, 500);
    },
    async createIssue(userId: number, projectId: string, input: Record<string, unknown>) {
      const selected = requiredLink(projectId);
      const data = await deps.query<{
        issueCreate: { success: boolean; issue: IssueNode };
      }>(userId, CREATE_ISSUE_MUTATION, {
        input: {
          ...input,
          teamId: selected.teamId,
          ...(selected.linearProjectId ? { projectId: selected.linearProjectId } : {}),
        },
      });
      if (!data.issueCreate.success)
        throw new LinearError('Linear issue creation failed', 502, 'LINEAR_API_ERROR');
      return mapIssue(data.issueCreate.issue);
    },
    async updateIssue(
      userId: number,
      projectId: string,
      issueId: string,
      input: Record<string, unknown>,
    ) {
      requiredLink(projectId);
      const data = await deps.query<{
        issueUpdate: { success: boolean; issue: IssueNode };
      }>(userId, UPDATE_ISSUE_MUTATION, { id: issueId, input });
      if (!data.issueUpdate.success)
        throw new LinearError('Linear issue update failed', 502, 'LINEAR_API_ERROR');
      return mapIssue(data.issueUpdate.issue);
    },
  };
  return service;
}
