import { sql } from 'kysely';
import { db } from '../db/index.js';
import { buildJourneyView } from './journey-first.js';

/** Resolve a project by key or UUID inside the actor's workspace. */
async function resolveProject(workspaceId: string, raw: unknown) {
  const key = String(raw || '').trim();
  if (!key) return { error: 'project_key is required' };
  const project = await db
    .selectFrom('projects')
    .select(['id', 'project_key', 'name'])
    .where('workspace_id', '=', workspaceId)
    .where((eb) =>
      eb.or([
        eb('project_key', '=', key.toUpperCase()),
        eb('id', '=', key.length === 36 ? key : '00000000-0000-0000-0000-000000000000')
      ])
    )
    .executeTakeFirst();
  if (!project) return { error: `Project '${key}' was not found in this workspace.` };
  return project;
}

export interface McpToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: {
      type: 'object';
      properties: Record<string, unknown>;
      required?: string[];
    };
  };
}

export const ASSISTANT_MCP_TOOLS: McpToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'list_workspace_projects',
      description: 'List all engineering projects in the user’s current workspace with their project keys, names, and descriptions.',
      parameters: {
        type: 'object',
        properties: {}
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_project_details',
      description: 'Get detailed information, task counts by status, and recent issues for a project by key (e.g. FLOW, PROJ) or id.',
      parameters: {
        type: 'object',
        properties: {
          project_key: {
            type: 'string',
            description: 'The uppercase 2-10 letter project key (e.g. "PROJ", "FLOW") or project UUID'
          }
        },
        required: ['project_key']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_project_issues',
      description: 'List and filter tasks/issues in a project or across the workspace by project key, status, or search term.',
      parameters: {
        type: 'object',
        properties: {
          project_key: {
            type: 'string',
            description: 'Optional project key to filter issues for a specific project'
          },
          status: {
            type: 'string',
            enum: ['Open', 'In Progress', 'Done'],
            description: 'Optional issue status filter'
          },
          query: {
            type: 'string',
            description: 'Optional text keyword to search issue summaries and descriptions'
          }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_issue_details',
      description: 'Get complete details for a specific issue/task by its key (e.g. "BUILD-1", "BOTTLE-2").',
      parameters: {
        type: 'object',
        properties: {
          issue_key: {
            type: 'string',
            description: 'The task key, e.g. "BUILD-1"'
          }
        },
        required: ['issue_key']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_products',
      description: 'List hardware and software products in this workspace, their lifecycle stages, target prices, and BOM costs.',
      parameters: {
        type: 'object',
        properties: {}
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_project_journey',
      description: 'Get the development Journey for a project: stages with progress states, next action, blockers, pending approvals, upcoming milestones and every activity with its id.',
      parameters: {
        type: 'object',
        properties: {
          project_key: {
            type: 'string',
            description: 'The project key (e.g. \"BUILD\") or project UUID'
          }
        },
        required: ['project_key']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'search_help_centre',
      description: 'Search official Solution Velocity guides, documentation, and help articles.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'The search query or topic to look up in the Help Centre'
          }
        },
        required: ['query']
      }
    }
  }
];

export async function executeInternalMcpTool(
  actor: { workspaceId: string; userId: string; role?: string; isAdmin?: boolean },
  name: string,
  args: Record<string, unknown>
): Promise<unknown> {
  try {
    switch (name) {
      case 'list_workspace_projects': {
        const projects = await db
          .selectFrom('projects')
          .select(['id', 'project_key', 'name', 'description', 'updated_at'])
          .where('workspace_id', '=', actor.workspaceId)
          .orderBy('updated_at', 'desc')
          .limit(30)
          .execute();
        return {
          count: projects.length,
          projects: projects.map((p) => ({
            id: p.id,
            key: p.project_key,
            name: p.name,
            description: p.description
          }))
        };
      }

      case 'get_project_details': {
        const rawKey = String(args.project_key || '').trim();
        const key = rawKey.toUpperCase();
        const project = await db
          .selectFrom('projects')
          .selectAll()
          .where('workspace_id', '=', actor.workspaceId)
          .where((eb) =>
            eb.or([
              eb('project_key', '=', key),
              eb('id', '=', rawKey.length === 36 ? rawKey : '00000000-0000-0000-0000-000000000000')
            ])
          )
          .executeTakeFirst();

        if (!project) {
          return { error: `Project '${rawKey}' was not found in this workspace.` };
        }

        const counts = await sql<{ status: string; count: number }>`
          SELECT status, count(*)::int AS count
          FROM issues
          WHERE project_id = ${project.id}::uuid
          GROUP BY status
        `.execute(db);

        const issues = await db
          .selectFrom('issues')
          .select(['issue_number', 'type', 'priority', 'status', 'summary'])
          .where('project_id', '=', project.id)
          .orderBy('updated_at', 'desc')
          .limit(20)
          .execute();

        return {
          id: project.id,
          key: project.project_key,
          name: project.name,
          description: project.description,
          total_issues: issues.length,
          status_breakdown: Object.fromEntries(counts.rows.map((r) => [r.status, r.count])),
          recent_issues: issues.map((i) => ({
            key: `${project.project_key}-${i.issue_number}`,
            type: i.type,
            priority: i.priority,
            status: i.status,
            summary: i.summary
          }))
        };
      }

      case 'list_project_issues': {
        let query = db
          .selectFrom('issues as i')
          .innerJoin('projects as p', 'p.id', 'i.project_id')
          .select(['p.project_key', 'i.issue_number', 'i.type', 'i.priority', 'i.status', 'i.summary', 'i.description'])
          .where('p.workspace_id', '=', actor.workspaceId);

        if (args.project_key) {
          query = query.where('p.project_key', '=', String(args.project_key).toUpperCase().trim());
        }
        if (args.status && ['Open', 'In Progress', 'Done'].includes(String(args.status))) {
          query = query.where('i.status', '=', args.status as any);
        }
        if (args.query) {
          const s = `%${String(args.query).replace(/[\\%_]/g, '\\$&')}%`;
          query = query.where((eb) =>
            eb.or([eb('i.summary', 'ilike', s), eb('i.description', 'ilike', s)])
          );
        }

        const rows = await query.orderBy('i.updated_at', 'desc').limit(25).execute();
        return {
          count: rows.length,
          issues: rows.map((r) => ({
            key: `${r.project_key}-${r.issue_number}`,
            type: r.type,
            priority: r.priority,
            status: r.status,
            summary: r.summary,
            description: r.description
          }))
        };
      }

      case 'get_issue_details': {
        const issueKey = String(args.issue_key || '').trim().toUpperCase();
        const match = issueKey.match(/^([A-Z0-9]+)-(\d+)$/);
        if (!match) {
          return { error: `Invalid issue key format '${issueKey}'. Expected format like 'BUILD-1'.` };
        }
        const [_, projKey, numStr] = match;
        const issueNum = parseInt(numStr, 10);

        const project = await db
          .selectFrom('projects')
          .select(['id', 'project_key', 'name'])
          .where('workspace_id', '=', actor.workspaceId)
          .where('project_key', '=', projKey)
          .executeTakeFirst();

        if (!project) {
          return { error: `Project '${projKey}' not found in this workspace.` };
        }

        const issue = await db
          .selectFrom('issues')
          .selectAll()
          .where('project_id', '=', project.id)
          .where('issue_number', '=', issueNum)
          .executeTakeFirst();

        if (!issue) {
          return { error: `Issue '${issueKey}' not found in project '${projKey}'.` };
        }

        return {
          issue_key: issueKey,
          id: issue.id,
          project_key: project.project_key,
          project_name: project.name,
          type: issue.type,
          status: issue.status,
          priority: issue.priority,
          summary: issue.summary,
          description: issue.description,
          labels: issue.labels,
          created_at: issue.created_at,
          updated_at: issue.updated_at,
          url: `/projects/${project.id}/issues?issueId=${issue.id}`
        };
      }

      case 'list_products': {
        const products = await db
          .selectFrom('products')
          .select(['id', 'name', 'category', 'stage', 'description', 'target_price', 'labour', 'packaging', 'overhead'])
          .where('workspace_id', '=', actor.workspaceId)
          .orderBy('updated_at', 'desc')
          .limit(20)
          .execute();
        return {
          count: products.length,
          products
        };
      }

      case 'search_help_centre': {
        const q = String(args.query || '').toLowerCase().trim();
        const docs = await db
          .selectFrom('help_articles')
          .select(['slug', 'title', 'summary', 'body', 'keywords', 'category'])
          .where('status', '=', 'published')
          .where('audience', 'in', actor.role === 'member' && !actor.isAdmin ? ['everyone'] : ['everyone', 'workspace_admin'])
          .limit(50)
          .execute();

        const matches = docs
          .filter(
            (d) =>
              d.title.toLowerCase().includes(q) ||
              d.summary.toLowerCase().includes(q) ||
              d.body.toLowerCase().includes(q) ||
              d.keywords.some((k: string) => k.toLowerCase().includes(q))
          )
          .slice(0, 3);

        return {
          matches: matches.map((m) => ({
            title: m.title,
            summary: m.summary,
            body: m.body.slice(0, 1000),
            slug: m.slug,
            category: m.category
          }))
        };
      }

      case 'get_project_journey': {
        const project = await resolveProject(actor.workspaceId, args.project_key);
        if ('error' in project) return project;
        const view = await buildJourneyView(actor.workspaceId, project.id);
        return {
          project: { key: project.project_key, name: project.name },
          journey: view.journey,
          percent: view.summary.percent,
          next_action: view.summary.nextAction,
          blockers: view.summary.blockers,
          pending_approvals: view.summary.pendingApprovals,
          upcoming_milestones: view.summary.upcomingMilestones,
          stages: view.stages.map((stage) => ({
            id: stage.id,
            name: stage.name,
            state: stage.state,
            percent: stage.percent,
            activities: stage.activities.map((a) => ({
              id: a.id,
              kind: a.kind,
              title: a.title,
              status: a.status,
              priority: a.priority,
              review_state: a.reviewState,
              due_at: a.dueAt,
              assignee: a.assigneeName,
              waiting_on: a.waitingOn.map((w) => w.title)
            })),
            tasks: stage.issues.map((i) => ({ key: i.key, summary: i.summary, status: i.status, priority: i.priority }))
          }))
        };
      }

      default:
        return { error: `Unknown MCP tool: ${name}` };
    }
  } catch (error) {
    return { error: (error as Error).message };
  }
}
