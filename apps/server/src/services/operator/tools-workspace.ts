import { isDeepStrictEqual } from 'node:util';
import { sql } from 'kysely';
import { z } from 'zod';
import {
  ISSUE_PRIORITIES,
  ISSUE_STATUSES,
  ISSUE_TYPES,
  JOURNEY_TEMPLATES,
  type AssistantMode,
  type Role,
  type ToolRiskLevel,
  type WorkspaceMode
} from '@sv/shared';
import type { AuthContext } from '../../auth/session.js';
import { db, type Db } from '../../db/index.js';
import { shortText, uuid } from '../../lib/http.js';
import { issueInput, projectInput, projectKey } from '../../lib/record-validation.js';
import { buildJourneyView, ensureProjectJourney, requireActivityOfProject } from '../journey-first.js';
import {
  appendJourneyRevision,
  assertCanDoJourneyWork,
  invalidateJourneyReview,
  lockJourneyProject
} from '../journey-progression.js';
import { listJourneyDesigns } from '../journey-records.js';

export interface WorkspaceToolActor {
  workspaceId: string;
  userId: string;
  role?: Role | string;
  workspaceMode?: WorkspaceMode | string;
  isAdmin?: boolean;
  projectId?: string | null;
}

export interface WorkspaceToolContext {
  projectId?: string | null;
  mode?: AssistantMode;
}

export interface WorkspaceToolSpec {
  name: string;
  description: string;
  riskLevel: ToolRiskLevel;
  parameters: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
  execute: (
    actor: WorkspaceToolActor,
    args: Record<string, unknown>,
    context?: WorkspaceToolContext
  ) => Promise<unknown>;
}

function toAuthContext(actor: WorkspaceToolActor): AuthContext {
  const role = actor.role === 'owner' || actor.role === 'admin' || actor.role === 'member' ? actor.role : 'member';
  const workspaceMode = actor.workspaceMode === 'team' ? 'team' : 'solo';
  return {
    sessionId: 'operator-tool',
    userId: actor.userId,
    name: 'Operator',
    email: '',
    workspaceId: actor.workspaceId,
    workspaceMode,
    role,
    isAdmin: Boolean(actor.isAdmin),
    isDemo: false
  };
}

function requireWorkspaceManager(actor: WorkspaceToolActor, actionLabel: string) {
  if (actor.role !== 'owner' && actor.role !== 'admin') {
    throw new Error(`Only workspace owners and admins can ${actionLabel}.`);
  }
}

function parseArgs<T extends z.ZodType>(schema: T, raw: unknown): z.infer<T> {
  const parsed = schema.safeParse(raw ?? {});
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const field = first?.path.join('.');
    throw new Error(field ? `${field}: ${first.message}` : first?.message || 'Invalid tool arguments');
  }
  return parsed.data;
}

const PROJECT_SCOPE_ERROR = 'Tool access is scoped to the selected project';

function getScopedProjectId(actor: WorkspaceToolActor, context?: WorkspaceToolContext): string | null {
  return context?.projectId !== undefined ? context.projectId : actor.projectId ?? null;
}

function assertProjectScopeAccess(
  actor: WorkspaceToolActor,
  rawArgs: Record<string, unknown>,
  context?: WorkspaceToolContext
): string | null {
  const scopedProjectId = getScopedProjectId(actor, context);
  const mode = context?.mode ?? 'workspace';
  if (!scopedProjectId && mode !== 'operator') {
    throw new Error(PROJECT_SCOPE_ERROR);
  }
  if (scopedProjectId) {
    const candidateId = rawArgs.projectId ?? rawArgs.project_id;
    if (typeof candidateId === 'string' && candidateId.trim() && candidateId.trim() !== scopedProjectId) {
      throw new Error(PROJECT_SCOPE_ERROR);
    }
  }
  return scopedProjectId;
}

async function assertForeignRecordIdentifiers(
  workspaceId: string,
  scopedProjectId: string | null,
  rawArgs: Record<string, unknown>,
  executor: Db = db
): Promise<void> {
  if (!scopedProjectId) return;

  const issueId = rawArgs.issueId ?? rawArgs.issue_id;
  if (typeof issueId === 'string' && issueId.trim()) {
    const trimmed = issueId.trim();
    if (!uuid.safeParse(trimmed).success) {
      throw new Error(PROJECT_SCOPE_ERROR);
    }
    const row = await executor
      .selectFrom('issues as i')
      .innerJoin('projects as p', 'p.id', 'i.project_id')
      .select('i.project_id')
      .where('p.workspace_id', '=', workspaceId)
      .where('i.id', '=', trimmed)
      .executeTakeFirst();
    if (!row || row.project_id !== scopedProjectId) {
      throw new Error(PROJECT_SCOPE_ERROR);
    }
  }

  const recordId = rawArgs.recordId ?? rawArgs.record_id;
  if (typeof recordId === 'string' && recordId.trim()) {
    const trimmed = recordId.trim();
    if (!uuid.safeParse(trimmed).success) {
      throw new Error(PROJECT_SCOPE_ERROR);
    }
    const row = await sql<{ project_id: string }>`
      SELECT r.project_id
      FROM journey_records r
      INNER JOIN projects p ON p.id = r.project_id
      WHERE r.id = ${trimmed}::uuid AND p.workspace_id = ${workspaceId}::uuid
    `.execute(executor);
    if (!row.rows[0] || row.rows[0].project_id !== scopedProjectId) {
      throw new Error(PROJECT_SCOPE_ERROR);
    }
  }
}

async function resolveProject(workspaceId: string, raw: unknown, executor: Db = db) {
  const key = String(raw ?? '').trim();
  if (!key) throw new Error('project_key is required.');
  const uuidCandidate = uuid.safeParse(key).success ? key : '00000000-0000-0000-0000-000000000000';
  const project = await executor
    .selectFrom('projects')
    .select(['id', 'workspace_id', 'project_key', 'name', 'description', 'next_issue_number'])
    .where('workspace_id', '=', workspaceId)
    .where((eb) => eb.or([eb('project_key', '=', key.toUpperCase()), eb('id', '=', uuidCandidate)]))
    .executeTakeFirst();
  if (!project) {
    throw new Error(`Project '${key}' was not found in this workspace.`);
  }
  return project;
}

async function resolveScopedProject(
  workspaceId: string,
  rawTarget: unknown,
  scopedProjectId: string | null,
  rawArgs: Record<string, unknown>,
  executor: Db = db
) {
  if (!scopedProjectId) {
    const fallbackTarget = rawTarget ?? rawArgs.projectKey ?? rawArgs.project_key ?? rawArgs.projectId ?? rawArgs.project_id;
    return resolveProject(workspaceId, fallbackTarget, executor);
  }

  const project = await executor
    .selectFrom('projects')
    .select(['id', 'workspace_id', 'project_key', 'name', 'description', 'next_issue_number'])
    .where('workspace_id', '=', workspaceId)
    .where('id', '=', scopedProjectId)
    .executeTakeFirst();
  if (!project) {
    throw new Error(`Selected project was not found in this workspace.`);
  }

  const candidate = rawTarget ?? rawArgs.projectKey ?? rawArgs.project_key;
  if (typeof candidate === 'string' && candidate.trim()) {
    const normalized = candidate.trim();
    if (normalized !== project.id && normalized.toUpperCase() !== project.project_key) {
      throw new Error(PROJECT_SCOPE_ERROR);
    }
  }
  const candidateId = rawArgs.projectId ?? rawArgs.project_id;
  if (typeof candidateId === 'string' && candidateId.trim() && candidateId.trim() !== project.id) {
    throw new Error(PROJECT_SCOPE_ERROR);
  }
  return project;
}

async function assertWorkspaceAssignee(trx: Db, workspaceId: string, assigneeId: string | null | undefined) {
  if (!assigneeId) return;
  const membership = await trx
    .selectFrom('memberships')
    .select('user_id')
    .where('workspace_id', '=', workspaceId)
    .where('user_id', '=', assigneeId)
    .executeTakeFirst();
  if (!membership) {
    throw new Error('Assignee must be a member of this workspace.');
  }
}

async function assertStageOfProject(trx: Db, projectId: string, stageId: string | null | undefined) {
  if (!stageId) return;
  const stage = await trx
    .selectFrom('journey_stages')
    .select('id')
    .where('id', '=', stageId)
    .where('project_id', '=', projectId)
    .executeTakeFirst();
  if (!stage) {
    throw new Error('Stage must belong to this project.');
  }
}

const createJourneyRecordSchema = z.discriminatedUnion('kind', [
  z.object({
    project_key: z.string().trim().min(1),
    activity_id: uuid,
    kind: z.literal('note'),
    text: shortText(4000).min(1)
  }),
  z.object({
    project_key: z.string().trim().min(1),
    activity_id: uuid,
    kind: z.literal('requirement'),
    label: shortText(200).min(1),
    text: shortText(4000).optional(),
    state: z.enum(['To do', 'In progress', 'Done']).default('To do')
  }),
  z.object({
    project_key: z.string().trim().min(1),
    activity_id: uuid,
    kind: z.literal('part'),
    label: shortText(200).min(1),
    quantity: z.number().positive().max(1e9),
    text: shortText(4000).default('')
  }),
  z.object({
    project_key: z.string().trim().min(1),
    activity_id: uuid,
    kind: z.literal('test'),
    label: shortText(200).min(1),
    text: shortText(4000).min(1),
    fix: shortText(4000).default(''),
    fixed: z.boolean().default(false),
    outcome: z.enum(['passed', 'failed', 'inconclusive']).optional()
  }),
  z.object({
    project_key: z.string().trim().min(1),
    activity_id: uuid,
    kind: z.enum(['change', 'research', 'budget', 'decision']),
    label: shortText(200).min(1),
    text: shortText(4000).min(1)
  })
]);

export const WORKSPACE_TOOL_SPECS: WorkspaceToolSpec[] = [
  {
    name: 'list_workspace_projects',
    description:
      'List all engineering projects in the user’s current workspace with their project keys, names, and descriptions.',
    riskLevel: 'read',
    parameters: {
      type: 'object',
      properties: {}
    },
    execute: async (actor) => {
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
  },
  {
    name: 'get_project_details',
    description:
      'Get detailed information, task counts by status, and recent issues for a project by key (e.g. FLOW, PROJ) or id.',
    riskLevel: 'read',
    parameters: {
      type: 'object',
      properties: {
        project_key: {
          type: 'string',
          description: 'The uppercase 2-10 letter project key (e.g. "PROJ", "FLOW") or project UUID'
        }
      },
      required: ['project_key']
    },
    execute: async (actor, rawArgs, context) => {
      const scopedProjectId = assertProjectScopeAccess(actor, rawArgs, context);
      await assertForeignRecordIdentifiers(actor.workspaceId, scopedProjectId, rawArgs);
      const args = parseArgs(
        z.object({ project_key: z.string().trim().min(1).optional() }),
        {
          ...rawArgs,
          project_key: rawArgs.project_key ?? rawArgs.projectKey
        }
      );
      const project = await resolveScopedProject(actor.workspaceId, args.project_key, scopedProjectId, rawArgs);

      const counts = await sql<{ status: string; count: number }>`
        SELECT status, count(*)::int AS count
        FROM issues
        WHERE project_id = ${project.id}::uuid
        GROUP BY status
      `.execute(db);

      const issues = await db
        .selectFrom('issues')
        .select(['id', 'issue_number', 'type', 'priority', 'status', 'summary', 'stage_id'])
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
          id: i.id,
          key: `${project.project_key}-${i.issue_number}`,
          type: i.type,
          priority: i.priority,
          status: i.status,
          summary: i.summary,
          stage_id: i.stage_id
        }))
      };
    }
  },
  {
    name: 'list_project_issues',
    description:
      'List and filter tasks/issues in a project or across the workspace by project key, status, or search term.',
    riskLevel: 'read',
    parameters: {
      type: 'object',
      properties: {
        project_key: {
          type: 'string',
          description: 'Optional project key to filter issues for a specific project'
        },
        status: {
          type: 'string',
          enum: [...ISSUE_STATUSES],
          description: 'Optional issue status filter'
        },
        query: {
          type: 'string',
          description: 'Optional text keyword to search issue summaries and descriptions'
        }
      }
    },
    execute: async (actor, rawArgs, context) => {
      const scopedProjectId = assertProjectScopeAccess(actor, rawArgs, context);
      await assertForeignRecordIdentifiers(actor.workspaceId, scopedProjectId, rawArgs);
      const args = parseArgs(
        z.object({
          project_key: z.string().trim().optional(),
          status: z.enum(ISSUE_STATUSES).optional(),
          query: z.string().trim().max(200).optional()
        }),
        {
          ...rawArgs,
          project_key: rawArgs.project_key ?? rawArgs.projectKey
        }
      );

      let query = db
        .selectFrom('issues as i')
        .innerJoin('projects as p', 'p.id', 'i.project_id')
        .select([
          'i.id',
          'p.project_key',
          'i.issue_number',
          'i.type',
          'i.priority',
          'i.status',
          'i.summary',
          'i.description',
          'i.stage_id'
        ])
        .where('p.workspace_id', '=', actor.workspaceId);

      if (scopedProjectId) {
        const scopedProject = await resolveScopedProject(actor.workspaceId, args.project_key, scopedProjectId, rawArgs);
        query = query.where('p.id', '=', scopedProject.id);
      } else if (args.project_key) {
        query = query.where('p.project_key', '=', args.project_key.toUpperCase());
      }
      if (args.status) {
        query = query.where('i.status', '=', args.status);
      }
      if (args.query) {
        const s = `%${args.query.replace(/[\\%_]/g, '\\$&')}%`;
        query = query.where((eb) => eb.or([eb('i.summary', 'ilike', s), eb('i.description', 'ilike', s)]));
      }

      const rows = await query.orderBy('i.updated_at', 'desc').limit(30).execute();
      return {
        count: rows.length,
        issues: rows.map((r) => ({
          id: r.id,
          key: `${r.project_key}-${r.issue_number}`,
          type: r.type,
          priority: r.priority,
          status: r.status,
          summary: r.summary,
          description: r.description,
          stage_id: r.stage_id
        }))
      };
    }
  },
  {
    name: 'get_issue_details',
    description: 'Get complete details for a specific issue/task by its key (e.g. "BUILD-1", "BOTTLE-2").',
    riskLevel: 'read',
    parameters: {
      type: 'object',
      properties: {
        issue_key: {
          type: 'string',
          description: 'The task key, e.g. "BUILD-1"'
        }
      },
      required: ['issue_key']
    },
    execute: async (actor, rawArgs, context) => {
      const scopedProjectId = assertProjectScopeAccess(actor, rawArgs, context);
      await assertForeignRecordIdentifiers(actor.workspaceId, scopedProjectId, rawArgs);
      const args = parseArgs(z.object({ issue_key: z.string().trim().min(1) }), {
        ...rawArgs,
        issue_key: rawArgs.issue_key ?? rawArgs.issueKey
      });
      const issueKey = args.issue_key.toUpperCase();
      const match = issueKey.match(/^([A-Z0-9]+)-(\d+)$/);
      if (!match) {
        throw new Error(`Invalid issue key format '${issueKey}'. Expected format like 'BUILD-1'.`);
      }
      const [, projKey, numStr] = match;
      const issueNum = Number.parseInt(numStr, 10);

      const project = await db
        .selectFrom('projects')
        .select(['id', 'project_key', 'name'])
        .where('workspace_id', '=', actor.workspaceId)
        .where('project_key', '=', projKey)
        .executeTakeFirst();
      if (!project) {
        if (scopedProjectId) {
          throw new Error(PROJECT_SCOPE_ERROR);
        }
        throw new Error(`Project '${projKey}' not found in this workspace.`);
      }
      if (scopedProjectId && project.id !== scopedProjectId) {
        throw new Error(PROJECT_SCOPE_ERROR);
      }

      const issue = await db
        .selectFrom('issues')
        .selectAll()
        .where('project_id', '=', project.id)
        .where('issue_number', '=', issueNum)
        .executeTakeFirst();
      if (!issue) {
        throw new Error(`Issue '${issueKey}' not found in project '${projKey}'.`);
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
        stage_id: issue.stage_id,
        assignee_id: issue.assignee_id,
        created_at: issue.created_at,
        updated_at: issue.updated_at,
        url: `/projects/${project.id}/issues?issueId=${issue.id}`
      };
    }
  },
  {
    name: 'list_products',
    description:
      'List hardware and software products in this workspace, their lifecycle stages, target prices, and BOM costs.',
    riskLevel: 'read',
    parameters: {
      type: 'object',
      properties: {}
    },
    execute: async (actor) => {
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
  },
  {
    name: 'get_project_journey',
    description:
      'Get the development Journey for a project: stages with progress states, next action, blockers, pending approvals, upcoming milestones and every activity with its id.',
    riskLevel: 'read',
    parameters: {
      type: 'object',
      properties: {
        project_key: {
          type: 'string',
          description: 'The project key (e.g. "BUILD") or project UUID'
        }
      },
      required: ['project_key']
    },
    execute: async (actor, rawArgs, context) => {
      const scopedProjectId = assertProjectScopeAccess(actor, rawArgs, context);
      await assertForeignRecordIdentifiers(actor.workspaceId, scopedProjectId, rawArgs);
      const args = parseArgs(
        z.object({ project_key: z.string().trim().min(1).optional() }),
        {
          ...rawArgs,
          project_key: rawArgs.project_key ?? rawArgs.projectKey
        }
      );
      const project = await resolveScopedProject(actor.workspaceId, args.project_key, scopedProjectId, rawArgs);
      const view = await buildJourneyView(actor.workspaceId, project.id);
      return {
        project: { id: project.id, key: project.project_key, name: project.name },
        journey: view.journey,
        percent: view.summary.percent,
        readiness: view.summary.readiness ?? null,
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
          tasks: stage.issues.map((i) => ({
            id: i.id,
            key: i.key,
            summary: i.summary,
            status: i.status,
            priority: i.priority
          }))
        }))
      };
    }
  },
  {
    name: 'list_journey_records',
    description:
      'List saved Journey evidence records (notes, requirements, parts, tests, changes, research, budgets, decisions, files, releases) for a project.',
    riskLevel: 'read',
    parameters: {
      type: 'object',
      properties: {
        project_key: {
          type: 'string',
          description: 'The project key (e.g. "BUILD") or project UUID'
        },
        kind: {
          type: 'string',
          description: 'Optional record kind filter (note, requirement, part, test, change, research, budget, decision, file, release)'
        },
        activity_id: {
          type: 'string',
          description: 'Optional Journey activity UUID to filter records for one step'
        }
      },
      required: ['project_key']
    },
    execute: async (actor, rawArgs, context) => {
      const scopedProjectId = assertProjectScopeAccess(actor, rawArgs, context);
      await assertForeignRecordIdentifiers(actor.workspaceId, scopedProjectId, rawArgs);
      const args = parseArgs(
        z.object({
          project_key: z.string().trim().min(1).optional(),
          kind: z.string().trim().optional(),
          activity_id: uuid.optional()
        }),
        {
          ...rawArgs,
          project_key: rawArgs.project_key ?? rawArgs.projectKey
        }
      );
      const project = await resolveScopedProject(actor.workspaceId, args.project_key, scopedProjectId, rawArgs);
      const kindFilter = args.kind ? sql`AND r.kind = ${args.kind}` : sql``;
      const activityFilter = args.activity_id ? sql`AND r.activity_id = ${args.activity_id}::uuid` : sql``;

      const result = await sql<{
        id: string;
        activity_id: string | null;
        kind: string;
        label: string;
        data: unknown;
        created_at: Date;
        updated_at: Date;
      }>`
        SELECT r.id, r.activity_id, r.kind, r.label,
          CASE WHEN r.kind = 'release' THEN jsonb_build_object('records', r.data->'records') ELSE r.data END AS data,
          r.created_at, r.updated_at
        FROM journey_records r
        WHERE r.project_id = ${project.id}::uuid ${kindFilter} ${activityFilter}
        ORDER BY r.updated_at DESC, r.id
        LIMIT 100
      `.execute(db);

      return {
        project_key: project.project_key,
        count: result.rows.length,
        records: result.rows
      };
    }
  },
  {
    name: 'list_designs',
    description: 'List diagrams, 3D CAD models, and parametric sketches in the workspace or for a specific project.',
    riskLevel: 'read',
    parameters: {
      type: 'object',
      properties: {
        project_key: {
          type: 'string',
          description: 'Optional project key or UUID to filter designs for one project'
        },
        kind: {
          type: 'string',
          enum: ['diagram', 'sketch', 'model'],
          description: 'Optional design kind filter'
        }
      }
    },
    execute: async (actor, rawArgs, context) => {
      const scopedProjectId = assertProjectScopeAccess(actor, rawArgs, context);
      await assertForeignRecordIdentifiers(actor.workspaceId, scopedProjectId, rawArgs);
      const args = parseArgs(
        z.object({
          project_key: z.string().trim().optional(),
          kind: z.enum(['diagram', 'sketch', 'model']).optional()
        }),
        {
          ...rawArgs,
          project_key: rawArgs.project_key ?? rawArgs.projectKey
        }
      );

      if (scopedProjectId || args.project_key) {
        const project = await resolveScopedProject(actor.workspaceId, args.project_key, scopedProjectId, rawArgs);
        const all = await listJourneyDesigns(project.id, actor.workspaceId);
        const filtered = args.kind ? all.filter((item) => item.kind === args.kind) : all;
        return {
          project_key: project.project_key,
          count: filtered.length,
          designs: filtered
        };
      }

      const kindFilter = args.kind ? sql`AND d.kind = ${args.kind}` : sql``;
      const rows = await sql<{
        id: string;
        kind: string;
        title: string;
        head_revision: number;
        project_id: string | null;
        journey_activity_id: string | null;
        updated_at: Date;
      }>`
        SELECT d.id, d.kind, d.title, d.head_revision, d.project_id, d.journey_activity_id, d.updated_at
        FROM (
          SELECT id, kind, title, head_revision, project_id, journey_activity_id, updated_at, workspace_id
          FROM design_documents
          UNION ALL
          SELECT id, 'sketch' AS kind, name AS title, head_revision, project_id, journey_activity_id, updated_at, workspace_id
          FROM cad_documents
          WHERE archived_at IS NULL
        ) d
        WHERE d.workspace_id = ${actor.workspaceId}::uuid ${kindFilter}
        ORDER BY d.updated_at DESC
        LIMIT 100
      `.execute(db);

      return {
        count: rows.rows.length,
        designs: rows.rows
      };
    }
  },
  {
    name: 'search_help_centre',
    description: 'Search official Solution Velocity guides, documentation, and help articles.',
    riskLevel: 'read',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'The search query or topic to look up in the Help Centre'
        }
      },
      required: ['query']
    },
    execute: async (actor, rawArgs) => {
      const args = parseArgs(z.object({ query: z.string().trim().min(1).max(300) }), rawArgs);
      const pattern = `%${args.query.replace(/[\\%_]/g, '\\$&')}%`;
      const audiences: Array<'everyone' | 'workspace_admin'> =
        actor.role === 'member' && !actor.isAdmin ? ['everyone'] : ['everyone', 'workspace_admin'];
      const matches = await db
        .selectFrom('help_articles')
        .select(['slug', 'title', 'summary', 'body', 'keywords', 'category'])
        .where('status', '=', 'published')
        .where('audience', 'in', audiences)
        .where((eb) =>
          eb.or([
            eb('title', 'ilike', pattern),
            eb('summary', 'ilike', pattern),
            eb('body', 'ilike', pattern),
            sql<boolean>`array_to_string(keywords, ' ') ILIKE ${pattern}`
          ])
        )
        .orderBy('updated_at', 'desc')
        .orderBy('id', 'asc')
        .limit(3)
        .execute();

      return {
        matches: matches.map((m) => ({
          title: m.title,
          summary: m.summary,
          body: m.body.slice(0, 1200),
          slug: m.slug,
          category: m.category
        }))
      };
    }
  },
  {
    name: 'create_project',
    description:
      'Create a new engineering project and seed its Journey lifecycle in the current workspace (requires workspace owner or admin role).',
    riskLevel: 'write_reversible',
    parameters: {
      type: 'object',
      properties: {
        key: {
          type: 'string',
          description: 'Uppercase 2-10 letter/digit project key starting with a letter (e.g. "DRONE")'
        },
        name: {
          type: 'string',
          description: 'Human-readable project name'
        },
        description: {
          type: 'string',
          description: 'Optional project description'
        },
        template: {
          type: 'string',
          enum: [...JOURNEY_TEMPLATES],
          description: 'Journey lifecycle template (hardware, software, research, or general)'
        }
      },
      required: ['key', 'name']
    },
    execute: async (actor, rawArgs) => {
      requireWorkspaceManager(actor, 'create projects');
      const input = parseArgs(projectInput, rawArgs);

      const created = await db.transaction().execute(async (trx) => {
        const existing = await trx
          .selectFrom('projects')
          .select('id')
          .where('workspace_id', '=', actor.workspaceId)
          .where('project_key', '=', input.key)
          .executeTakeFirst();
        if (existing) {
          throw new Error(`Project key '${input.key}' is already in use in this workspace.`);
        }

        const project = await trx
          .insertInto('projects')
          .values({
            workspace_id: actor.workspaceId,
            project_key: input.key,
            name: input.name,
            description: input.description,
            created_by: actor.userId,
            updated_at: new Date()
          })
          .returning(['id', 'project_key', 'name', 'description', 'created_at', 'updated_at'])
          .executeTakeFirstOrThrow();

        await ensureProjectJourney(trx, project, input.template, actor.userId);
        return project;
      });

      return {
        id: created.id,
        key: created.project_key,
        name: created.name,
        description: created.description,
        template: input.template,
        url: `/?project=${created.id}`
      };
    }
  },
  {
    name: 'update_project_details',
    description:
      'Update a project name and/or description in the current workspace (requires workspace owner or admin role).',
    riskLevel: 'write_reversible',
    parameters: {
      type: 'object',
      properties: {
        project_key: {
          type: 'string',
          description: 'Project key or UUID'
        },
        name: {
          type: 'string',
          description: 'New project name'
        },
        description: {
          type: 'string',
          description: 'New project description'
        }
      },
      required: ['project_key']
    },
    execute: async (actor, rawArgs, context) => {
      requireWorkspaceManager(actor, 'update project details');
      const scopedProjectId = assertProjectScopeAccess(actor, rawArgs, context);
      await assertForeignRecordIdentifiers(actor.workspaceId, scopedProjectId, rawArgs);
      const args = parseArgs(
        z
          .object({
            project_key: z.string().trim().min(1).optional(),
            name: shortText(120).min(1).optional(),
            description: shortText(2000).optional()
          })
          .refine((val) => val.name !== undefined || val.description !== undefined, {
            message: 'Provide at least name or description to update.'
          }),
        {
          ...rawArgs,
          project_key: rawArgs.project_key ?? rawArgs.projectKey
        }
      );

      const updated = await db.transaction().execute(async (trx) => {
        const project = await resolveScopedProject(actor.workspaceId, args.project_key, scopedProjectId, rawArgs, trx);
        await lockJourneyProject(trx, actor.workspaceId, project.id);
        return trx
          .updateTable('projects')
          .set({
            ...(args.name !== undefined ? { name: args.name } : {}),
            ...(args.description !== undefined ? { description: args.description } : {}),
            updated_at: new Date()
          })
          .where('id', '=', project.id)
          .where('workspace_id', '=', actor.workspaceId)
          .returning(['id', 'project_key', 'name', 'description', 'updated_at'])
          .executeTakeFirstOrThrow();
      });

      return {
        id: updated.id,
        key: updated.project_key,
        name: updated.name,
        description: updated.description
      };
    }
  },
  {
    name: 'create_issue',
    description: 'Create a new issue/task in a workspace project.',
    riskLevel: 'write_reversible',
    parameters: {
      type: 'object',
      properties: {
        project_key: {
          type: 'string',
          description: 'Project key (e.g. "BUILD") or UUID'
        },
        summary: {
          type: 'string',
          description: 'Short issue summary'
        },
        description: {
          type: 'string',
          description: 'Detailed description'
        },
        type: {
          type: 'string',
          enum: [...ISSUE_TYPES]
        },
        priority: {
          type: 'string',
          enum: [...ISSUE_PRIORITIES]
        },
        labels: {
          type: 'array',
          items: { type: 'string' }
        },
        stage_id: {
          type: 'string',
          description: 'Optional Journey stage UUID'
        },
        assignee_id: {
          type: 'string',
          description: 'Optional workspace member user UUID'
        }
      },
      required: ['project_key', 'summary']
    },
    execute: async (actor, rawArgs, context) => {
      const scopedProjectId = assertProjectScopeAccess(actor, rawArgs, context);
      await assertForeignRecordIdentifiers(actor.workspaceId, scopedProjectId, rawArgs);
      const args = parseArgs(
        issueInput.extend({
          project_key: z.string().trim().min(1).optional(),
          stage_id: uuid.nullable().optional(),
          assignee_id: uuid.nullable().optional()
        }),
        {
          ...rawArgs,
          project_key: rawArgs.project_key ?? rawArgs.projectKey
        }
      );
      const stageId = args.stageId ?? args.stage_id ?? null;
      const assigneeId = args.assigneeId ?? args.assignee_id ?? null;

      const created = await db.transaction().execute(async (trx) => {
        const projectRef = await resolveScopedProject(actor.workspaceId, args.project_key, scopedProjectId, rawArgs, trx);
        const project = await trx
          .selectFrom('projects')
          .select(['id', 'project_key', 'next_issue_number'])
          .where('id', '=', projectRef.id)
          .where('workspace_id', '=', actor.workspaceId)
          .forUpdate()
          .executeTakeFirstOrThrow();

        await assertWorkspaceAssignee(trx, actor.workspaceId, assigneeId);
        await assertStageOfProject(trx, project.id, stageId);
        if (actor.workspaceMode === 'team' && stageId && actor.role === 'member') {
          throw new Error('Only workspace owners and admins can assign work to a Journey stage.');
        }

        const issue = await trx
          .insertInto('issues')
          .values({
            project_id: project.id,
            issue_number: project.next_issue_number,
            type: args.type,
            priority: args.priority,
            summary: args.summary,
            description: args.description,
            labels: args.labels,
            reporter_id: actor.userId,
            assignee_id: assigneeId,
            stage_id: stageId,
            updated_at: new Date()
          })
          .returning(['id', 'issue_number', 'type', 'status', 'priority', 'summary', 'description', 'stage_id'])
          .executeTakeFirstOrThrow();

        await trx
          .updateTable('projects')
          .set({ next_issue_number: project.next_issue_number + 1, updated_at: new Date() })
          .where('id', '=', project.id)
          .execute();

        return { project, issue };
      });

      const key = `${created.project.project_key}-${created.issue.issue_number}`;
      return {
        id: created.issue.id,
        key,
        project_key: created.project.project_key,
        type: created.issue.type,
        status: created.issue.status,
        priority: created.issue.priority,
        summary: created.issue.summary,
        description: created.issue.description,
        stage_id: created.issue.stage_id,
        url: `/projects/${created.project.id}/issues?issueId=${created.issue.id}`
      };
    }
  },
  {
    name: 'update_issue',
    description: 'Update an existing issue/task by key (e.g. "BUILD-1").',
    riskLevel: 'write_reversible',
    parameters: {
      type: 'object',
      properties: {
        issue_key: {
          type: 'string',
          description: 'Issue key such as "BUILD-1"'
        },
        summary: { type: 'string' },
        description: { type: 'string' },
        status: { type: 'string', enum: [...ISSUE_STATUSES] },
        priority: { type: 'string', enum: [...ISSUE_PRIORITIES] },
        type: { type: 'string', enum: [...ISSUE_TYPES] },
        labels: { type: 'array', items: { type: 'string' } },
        stage_id: { type: ['string', 'null'] },
        assignee_id: { type: ['string', 'null'] }
      },
      required: ['issue_key']
    },
    execute: async (actor, rawArgs, context) => {
      const scopedProjectId = assertProjectScopeAccess(actor, rawArgs, context);
      await assertForeignRecordIdentifiers(actor.workspaceId, scopedProjectId, rawArgs);
      const args = parseArgs(
        issueInput
          .partial()
          .extend({
            issue_key: z.string().trim().min(1),
            status: z.enum(ISSUE_STATUSES).optional(),
            stage_id: uuid.nullable().optional(),
            assignee_id: uuid.nullable().optional()
          }),
        {
          ...rawArgs,
          issue_key: rawArgs.issue_key ?? rawArgs.issueKey
        }
      );
      const issueKey = args.issue_key.toUpperCase();
      const match = issueKey.match(/^([A-Z0-9]+)-(\d+)$/);
      if (!match) {
        throw new Error(`Invalid issue key format '${issueKey}'. Expected format like 'BUILD-1'.`);
      }
      const [, projKey, numStr] = match;
      const issueNum = Number.parseInt(numStr, 10);
      const authCtx = toAuthContext(actor);
      const nextAssignee = args.assigneeId !== undefined ? args.assigneeId : args.assignee_id;
      const nextStage = args.stageId !== undefined ? args.stageId : args.stage_id;

      const updated = await db.transaction().execute(async (trx) => {
        const project = await trx
          .selectFrom('projects')
          .select(['id', 'project_key'])
          .where('workspace_id', '=', actor.workspaceId)
          .where('project_key', '=', projKey)
          .executeTakeFirst();
        if (!project) {
          if (scopedProjectId) {
            throw new Error(PROJECT_SCOPE_ERROR);
          }
          throw new Error(`Project '${projKey}' not found in this workspace.`);
        }
        if (scopedProjectId && project.id !== scopedProjectId) {
          throw new Error(PROJECT_SCOPE_ERROR);
        }

        await lockJourneyProject(trx, actor.workspaceId, project.id);
        const existing = await trx
          .selectFrom('issues')
          .select(['id', 'assignee_id', 'stage_id'])
          .where('project_id', '=', project.id)
          .where('issue_number', '=', issueNum)
          .executeTakeFirst();
        if (!existing) throw new Error(`Issue '${issueKey}' not found in project '${projKey}'.`);

        if (actor.workspaceMode === 'team' && (existing.stage_id || nextStage)) {
          if (actor.role === 'member' && (nextAssignee !== undefined || nextStage !== undefined)) {
            throw new Error('Only workspace owners and admins can manage Journey assignments.');
          }
          if (args.status !== undefined) {
            assertCanDoJourneyWork(authCtx, existing);
            if (nextAssignee !== undefined) {
              assertCanDoJourneyWork(authCtx, { assignee_id: nextAssignee });
            }
          }
        }

        await assertWorkspaceAssignee(trx, actor.workspaceId, nextAssignee);
        await assertStageOfProject(trx, project.id, nextStage);

        const updates = {
          ...(args.type !== undefined ? { type: args.type } : {}),
          ...(args.status !== undefined ? { status: args.status } : {}),
          ...(args.priority !== undefined ? { priority: args.priority } : {}),
          ...(args.summary !== undefined ? { summary: args.summary } : {}),
          ...(args.description !== undefined ? { description: args.description } : {}),
          ...(args.labels !== undefined ? { labels: args.labels } : {}),
          ...(nextAssignee !== undefined ? { assignee_id: nextAssignee } : {}),
          ...(nextStage !== undefined ? { stage_id: nextStage } : {})
        };
        if (Object.keys(updates).length === 0) {
          throw new Error('No fields provided to update.');
        }

        const row = await trx
          .updateTable('issues')
          .set({ ...updates, updated_at: new Date() })
          .where('id', '=', existing.id)
          .where('project_id', '=', project.id)
          .returning(['id', 'issue_number', 'type', 'status', 'priority', 'summary', 'description', 'stage_id', 'assignee_id'])
          .executeTakeFirstOrThrow();

        return { project, row };
      });

      return {
        id: updated.row.id,
        key: `${updated.project.project_key}-${updated.row.issue_number}`,
        type: updated.row.type,
        status: updated.row.status,
        priority: updated.row.priority,
        summary: updated.row.summary,
        description: updated.row.description,
        stage_id: updated.row.stage_id,
        assignee_id: updated.row.assignee_id,
        url: `/projects/${updated.project.id}/issues?issueId=${updated.row.id}`
      };
    }
  },
  {
    name: 'create_journey_record',
    description:
      'Create or update a Journey evidence record (note, requirement, part, test, change, research, budget, or decision) on a project activity.',
    riskLevel: 'write_reversible',
    parameters: {
      type: 'object',
      properties: {
        project_key: { type: 'string', description: 'Project key or UUID' },
        activity_id: { type: 'string', description: 'Journey activity UUID' },
        kind: {
          type: 'string',
          enum: ['note', 'requirement', 'part', 'test', 'change', 'research', 'budget', 'decision']
        },
        label: { type: 'string', description: 'Record label (required for all kinds except note)' },
        text: { type: 'string', description: 'Record content/notes' },
        state: { type: 'string', enum: ['To do', 'In progress', 'Done'], description: 'Requirement state' },
        quantity: { type: 'number', description: 'Part quantity' },
        fix: { type: 'string', description: 'Test remediation notes' },
        fixed: { type: 'boolean', description: 'Whether test issue is fixed' },
        outcome: { type: 'string', enum: ['passed', 'failed', 'inconclusive'], description: 'Test outcome' }
      },
      required: ['project_key', 'activity_id', 'kind']
    },
    execute: async (actor, rawArgs, context) => {
      const scopedProjectId = assertProjectScopeAccess(actor, rawArgs, context);
      await assertForeignRecordIdentifiers(actor.workspaceId, scopedProjectId, rawArgs);
      const candidateProjectKey =
        (typeof rawArgs.project_key === 'string' && rawArgs.project_key.trim()) ||
        (typeof rawArgs.projectKey === 'string' && rawArgs.projectKey.trim()) ||
        (scopedProjectId ?? undefined);
      const data = parseArgs(createJourneyRecordSchema, {
        ...rawArgs,
        ...(candidateProjectKey ? { project_key: candidateProjectKey } : {})
      });
      const authCtx = toAuthContext(actor);

      return db.transaction().execute(async (trx) => {
        const project = await resolveScopedProject(actor.workspaceId, data.project_key, scopedProjectId, rawArgs, trx);
        await lockJourneyProject(trx, actor.workspaceId, project.id);
        const activity = await requireActivityOfProject(data.activity_id, project.id, trx);
        assertCanDoJourneyWork(authCtx, activity);

        if (activity.completion_policy && data.kind === 'test' && !data.outcome) {
          throw new Error('Record whether the test passed, failed, or is inconclusive.');
        }

        const name = 'label' in data ? data.label : 'Step notes';
        const { project_key: _pk, activity_id: _aid, ...payloadFields } = data;
        let payload: Record<string, unknown> = payloadFields;

        const { rows } = await sql<{ id: string; label: string; data: Record<string, unknown> }>`
          SELECT id, label, data FROM journey_records
          WHERE label = ${name}
            AND project_id = ${project.id}::uuid
            AND activity_id = ${activity.id}::uuid
            AND kind = ${data.kind}
        `.execute(trx);
        const previous = rows[0];

        if (data.kind === 'requirement' && previous) {
          const savedText = typeof previous.data.text === 'string' ? previous.data.text : undefined;
          if (data.text !== undefined && data.text !== (savedText ?? '')) {
            throw new Error('Existing requirement text cannot be overwritten directly; propose a change record instead.');
          }
          payload = { ...payload, text: savedText };
        }

        let recordId: string;
        if (previous) {
          if (!isDeepStrictEqual(previous.data, payload)) {
            await sql`
              UPDATE journey_records
              SET label = ${name}, data = ${JSON.stringify(payload)}::jsonb, updated_at = now()
              WHERE id = ${previous.id}::uuid
            `.execute(trx);
          }
          recordId = previous.id;
        } else {
          const inserted = await sql<{ id: string }>`
            INSERT INTO journey_records (project_id, activity_id, kind, label, data)
            VALUES (${project.id}::uuid, ${activity.id}::uuid, ${data.kind}, ${name}, ${JSON.stringify(payload)}::jsonb)
            RETURNING id
          `.execute(trx);
          recordId = inserted.rows[0].id;
        }

        await invalidateJourneyReview(trx, activity.id, project.id, actor.userId);
        if (activity.completion_policy) {
          await appendJourneyRevision(trx, {
            projectId: project.id,
            activityId: activity.id,
            actorId: actor.userId,
            action: 'evidence_saved',
            detail: `Saved ${data.kind} evidence.`,
            evidence: { previous: previous ?? null, saved: payload }
          });
        }

        return {
          id: recordId,
          project_key: project.project_key,
          activity_id: activity.id,
          kind: data.kind,
          label: name,
          updated: Boolean(previous)
        };
      });
    }
  }
];

export const WORKSPACE_TOOL_MAP = new Map(WORKSPACE_TOOL_SPECS.map((spec) => [spec.name, spec]));

export async function executeWorkspaceTool(
  actor: WorkspaceToolActor,
  name: string,
  args: Record<string, unknown>,
  context?: WorkspaceToolContext
): Promise<unknown> {
  const spec = WORKSPACE_TOOL_MAP.get(name);
  if (!spec) {
    throw new Error(`Unknown workspace tool: ${name}`);
  }
  return spec.execute(actor, args, context);
}

// Keep projectKey imported/used cleanly for callers expecting validation consistency
export { projectKey };
