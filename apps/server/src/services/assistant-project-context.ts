import { config } from '../config.js';
import { projectTrace } from './project-trace.js';
import { createHash } from 'node:crypto';
import fsPromises from 'node:fs/promises';
import { sql } from 'kysely';
import { db, type Db } from '../db/index.js';
import { HttpError, notFound } from '../lib/http.js';
import { readJourneyView, type JourneyViewer } from './journey-first.js';
import { ensureProjectWorkspaceDir } from './operator/safety.js';

interface SavedRecord {
  id: string;
  groupTotal: number;
  activityId: string | null;
  kind: string;
  label: string;
  text: string | null;
  state: string | null;
  outcome: string | null;
  quantity: string | null;
  filename: string | null;
}

export async function assistantProjectContext(workspaceId: string, projectId: string, activityId?: string, designId?: string, viewer?: JourneyViewer) {
  return db
    .transaction()
    .setIsolationLevel('repeatable read')
    .execute((trx) => readAssistantProjectContext(trx, workspaceId, projectId, activityId, designId, viewer));
}

async function readAssistantProjectContext(
  executor: Db,
  workspaceId: string,
  projectId: string,
  activityId?: string,
  designId?: string,
  viewer?: JourneyViewer
) {
  const view = await readJourneyView(workspaceId, projectId, executor, viewer);
  const preference=viewer?await sql<{level:string}>`SELECT level FROM studio_preferences
    WHERE project_id=${projectId} AND user_id=${viewer.userId}`.execute(executor):null;
  const designLevel=preference?.rows[0]?.level??'beginner';
  const stages = view.stages.map((stage) => ({
    name: stage.name,
    state: stage.state,
    milestone: stage.milestone,
    percent: stage.percent
  }));
  const activities = view.stages.flatMap((stage) => stage.activities.map((activity) => ({ ...activity, stage: stage.name })));
  const focused = activityId ? activities.find((activity) => activity.id === activityId) : undefined;
  if (activityId && !focused) throw notFound('Journey activity');

  const [records, changes, trace, pending, history] = await Promise.all([
    sql<SavedRecord>`
      WITH ranked AS (
        SELECT r.activity_id, r.kind, r.label, r.data, r.id, r.updated_at,
          row_number() OVER (PARTITION BY r.kind ORDER BY
            (r.activity_id = ${activityId ?? null}::uuid) DESC NULLS LAST, r.updated_at DESC, r.id) AS rank,
          count(*) OVER (PARTITION BY r.kind)::int AS "groupTotal"
        FROM journey_records r JOIN projects p ON p.id = r.project_id
        WHERE p.id = ${projectId}::uuid AND p.workspace_id = ${workspaceId}::uuid
          AND r.kind IN ('note', 'requirement', 'part', 'test', 'change', 'file', 'release', 'research', 'budget', 'decision')
      )
      SELECT r.id, r.activity_id AS "activityId", r.kind, r.label, r."groupTotal",
        left(r.data->>'text', 1000) AS text, r.data->>'state' AS state,
        r.data->>'outcome' AS outcome, r.data->>'quantity' AS quantity,
        (SELECT v.filename FROM journey_file_versions v WHERE v.record_id = r.id ORDER BY v.sequence DESC LIMIT 1) AS filename
      FROM ranked r WHERE r.rank <= 15
      ORDER BY (r.activity_id = ${activityId ?? null}::uuid) DESC NULLS LAST, r.updated_at DESC, r.id
    `.execute(executor),
    sql<{ kind: string; description: string }>`
      SELECT a.kind, left(a.description, 1000) AS description, a.applied_version AS version
      FROM journey_adaptations a JOIN projects p ON p.id = a.project_id
      WHERE p.id = ${projectId}::uuid AND p.workspace_id = ${workspaceId}::uuid AND a.status = 'approved'
      ORDER BY a.applied_version DESC LIMIT 12
    `.execute(executor),
    projectTrace(executor, workspaceId, projectId),
    sql<{kind:string; description:string; followUp:string; affected:string[]; version:number; current:number}>`
      SELECT a.kind, left(a.description,400) AS description, a.snapshot->'suggestedActivity'->>'title' AS "followUp",
        ARRAY(SELECT step->>'title' FROM jsonb_array_elements(a.snapshot->'affectedActivities') step LIMIT 8) AS affected,
        a.base_version AS version, j.adaptation_version AS current
      FROM journey_adaptations a JOIN project_journeys j ON j.project_id=a.project_id
      WHERE a.project_id=${projectId}::uuid AND a.status='pending' ORDER BY a.created_at DESC LIMIT 10`.execute(executor),
    sql<{id:string; revision:number; summary:string; createdAt:Date}>`
      SELECT * FROM (
        SELECT d.id,r.revision,left(concat_ws(' · ',(SELECT 'Review '||e.action FROM design_review_events e WHERE e.document_id=d.id AND e.revision=r.revision ORDER BY e.id DESC LIMIT 1),CASE WHEN r.source ? 'screens' THEN concat(jsonb_array_length(r.source->'screens'),' screens, first ',
            coalesce(r.source#>>'{screens,0,width}',CASE WHEN r.source#>>'{screens,0,size}'='mobile' THEN '390' ELSE '1280' END),
            ' × ',coalesce(r.source#>>'{screens,0,height}',CASE WHEN r.source#>>'{screens,0,size}'='mobile' THEN '844' ELSE '800' END),' px') END,
          CASE WHEN r.source ? 'profile' THEN concat(r.source->>'profile',' ',
            r.source->>'width',' × ', CASE WHEN r.source->>'profile'='circle' THEN r.source->>'width' ELSE r.source->>'depth' END,
            ' × ',r.source->>'height',' mm (main part), ',1+coalesce(jsonb_array_length(r.source->'parts'),0),' parts') END,
          r.summary,r.source#>>'{external,tool}',r.source#>>'{external,version}',
          r.source#>>'{external,subsystem}',r.source#>>'{external,file,name}',r.source#>>'{external,issues}',
          CASE WHEN r.source ? 'external' AND r.original_file IS NULL THEN 'Reference only' END),350) AS summary,r.created_at AS "createdAt"
        FROM design_documents d JOIN design_revisions r ON r.document_id=d.id
        WHERE d.project_id=${projectId}::uuid AND d.workspace_id=${workspaceId}::uuid
        UNION ALL
        SELECT d.id,r.revision,'Sketch revision',r.created_at FROM cad_documents d
        JOIN cad_document_revisions r ON r.document_id=d.id
        WHERE d.project_id=${projectId}::uuid AND d.workspace_id=${workspaceId}::uuid AND d.archived_at IS NULL
      ) revisions ORDER BY (id=${designId ?? null}::uuid) DESC, "createdAt" DESC LIMIT 20`.execute(executor)
  ]);

  const { designs } = trace;
  const linked = new Set(trace.links.map(l => l.requirementId));
  const focusedDesign = designId ? designs.find((design) => design.id === designId) : undefined;
  if (designId && !focusedDesign) throw notFound('Project design');

  const describe = (activity: (typeof activities)[number]) => ({
    id: activity.id,
    title: activity.title,
    stage: activity.stage,
    kind: activity.kind,
    status: activity.state ?? activity.status,
    description: activity.description.slice(0, 800),
    completion: activity.completionPolicy ?? null,
    prerequisites: activity.dependencies?.map(d => ({ id: d.id, title: d.title })),
    waitingOn: activity.waitingOn.map((item) => item.title),
    designs: activity.artifacts.slice(0, 5).map(({ title, type }) => ({ title, type })),
    blocker: activity.blockedReason || null,
    missingEvidence: activity.missingEvidence ?? [],
    approval: activity.reviewState
  });
  const next = view.summary.nextAction;
  return {
    designLevel,
    profile: view.journey.adaptiveProfile ?? null,
    template: view.journey.templateLabel,
    percent: view.summary.percent,
    stages,
    readiness: view.summary.readiness ?? null,
    nextAction: next
      ? { activityId: next.activityId, stage: next.stageName, title: next.title, kind: next.kind, reason: next.reason }
      : null,
    blockers: activities
      .filter((activity) => activity.status === 'blocked')
      .slice(0, 15)
      .map((activity) => `${activity.title}: ${activity.blockedReason || 'Marked as blocked'}`),
    pendingApprovals: activities
      .filter((activity) => activity.reviewState === 'pending')
      .slice(0, 15)
      .map((activity) => activity.title),
    focusedActivity: focused ? describe(focused) : null,
    focusedDesign: focusedDesign ?? null,
    recentCompletedActivities: activities
      .filter((activity) => (activity.state ?? activity.status) === 'completed')
      .slice(-15)
      .map(describe),
    pendingActivities: activities
      .filter((activity) => !activity.skipped && (activity.state ?? activity.status) !== 'completed')
      .slice(0, 15)
      .map(describe),
    pendingChanges: pending.rows,
    designHistory: history.rows,
    requirementLinks: trace.links.filter(l => !designId || l.designId === designId).slice(0,30),
    unlinkedRequirements: trace.requirements.filter(r => !linked.has(r.id))
      .slice(0,20).map(r => ({ id:r.id, label:r.label, activityId:r.activityId })),
    recentApprovedChanges: changes.rows,
    designs: focusedDesign ? [focusedDesign, ...designs.filter(d => d.id !== designId).slice(0,14)] : designs.slice(0,15),
    designCount: designs.length,
    savedRecords: records.rows
  };
}

export interface OrbitProjectIssueSummary {
  id: string;
  key: string;
  type: string;
  status: string;
  priority: string;
  summary: string;
  description: string;
}

export interface OrbitFullProjectContext {
  project: {
    id: string;
    projectKey: string;
    name: string;
    description: string;
    originalIdea?: string;
    workspaceRoot: string;
  };
  workspaceFiles: string[];
  journey: Awaited<ReturnType<typeof assistantProjectContext>> | null;
  openIssues: OrbitProjectIssueSummary[];
  contextHash: string;
}

export async function loadOrbitProjectContext(
  workspaceId: string,
  projectId: string,
  activityId?: string,
  designId?: string,
  viewer?: JourneyViewer
): Promise<OrbitFullProjectContext> {
  const projectRow = await db
    .selectFrom('projects')
    .select(['id', 'project_key', 'name', 'description', 'original_idea', 'workspace_root'])
    .where('id', '=', projectId)
    .where('workspace_id', '=', workspaceId)
    .executeTakeFirst();

  if (!projectRow) {
    throw notFound('Project');
  }

  const workspaceRoot = config.isProd ? '' : await ensureProjectWorkspaceDir(workspaceId, projectId, projectRow.workspace_root);

  const [journey, issueRows, dirEntries] = await Promise.all([
    assistantProjectContext(workspaceId, projectId, activityId, designId, viewer).catch((error) => {
      if (activityId || designId || !(error instanceof HttpError) || error.status !== 404) throw error;
      return null;
    }),
    sql<{
      id: string;
      issue_number: number;
      type: string;
      status: string;
      priority: string;
      summary: string;
      description: string;
    }>`
      SELECT id, issue_number, type, status, priority, summary, left(description, 400) AS description
      FROM issues
      WHERE project_id = ${projectId}::uuid AND status != 'Done'
      ORDER BY updated_at DESC, issue_number DESC
      LIMIT 15
    `.execute(db),
    config.isProd ? [] : fsPromises.readdir(workspaceRoot, { withFileTypes: true }).catch(() => [])
  ]);

  const workspaceFiles = dirEntries
    .filter((entry) => entry.name !== '.orbit-backups')
    .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
    .sort((a, b) => a.localeCompare(b))
    .slice(0, 40);

  const openIssues: OrbitProjectIssueSummary[] = issueRows.rows.map((row) => ({
    id: row.id,
    key: `${projectRow.project_key}-${row.issue_number}`,
    type: row.type,
    status: row.status,
    priority: row.priority,
    summary: row.summary,
    description: row.description
  }));

  const payload = {
    project: {
      id: projectRow.id,
      projectKey: projectRow.project_key,
      name: projectRow.name,
      description: projectRow.description,
      originalIdea: projectRow.original_idea ?? undefined,
      workspaceRoot
    },
    workspaceFiles,
    journey,
    openIssues
  };

  const contextHash = createHash('sha256').update(JSON.stringify(payload)).digest('hex');

  return {
    ...payload,
    contextHash
  };
}
