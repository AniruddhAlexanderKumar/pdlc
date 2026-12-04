import { sql } from 'kysely';
import { db, type Db } from '../db/index.js';
import { notFound } from '../lib/http.js';
import { listJourneyDesigns } from './journey-records.js';
import { readJourneyView } from './journey-first.js';

interface SavedRecord {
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

export async function assistantProjectContext(workspaceId: string, projectId: string, activityId?: string, designId?: string) {
  return db.transaction().setIsolationLevel('repeatable read')
    .execute(trx => readAssistantProjectContext(trx, workspaceId, projectId, activityId, designId));
}

async function readAssistantProjectContext(executor: Db, workspaceId: string, projectId: string, activityId?: string, designId?: string) {
  const view = await readJourneyView(workspaceId, projectId, executor);
  const stages = view.stages.map(stage => ({
    name: stage.name,
    state: stage.state,
    percent: stage.percent
  }));
  const activities = view.stages.flatMap(stage => stage.activities.map(activity => ({ ...activity, stage: stage.name })));
  const focused = activityId ? activities.find(activity => activity.id === activityId) : undefined;
  if (activityId && !focused) throw notFound('Journey activity');

  const [records, changes, designs] = await Promise.all([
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
      SELECT r.activity_id AS "activityId", r.kind, r.label, r."groupTotal",
        left(r.data->>'text', 1000) AS text, r.data->>'state' AS state,
        r.data->>'outcome' AS outcome, r.data->>'quantity' AS quantity,
        (SELECT v.filename FROM journey_file_versions v WHERE v.record_id = r.id ORDER BY v.sequence DESC LIMIT 1) AS filename
      FROM ranked r WHERE r.rank <= 8
      ORDER BY (r.activity_id = ${activityId ?? null}::uuid) DESC NULLS LAST, r.updated_at DESC, r.id
    `.execute(executor),
    sql<{ kind: string; description: string }>`
      SELECT DISTINCT ON (a.kind) a.kind, left(a.description, 1000) AS description
      FROM journey_adaptations a JOIN projects p ON p.id = a.project_id
      WHERE p.id = ${projectId}::uuid AND p.workspace_id = ${workspaceId}::uuid AND a.status = 'approved'
      ORDER BY a.kind, a.applied_version DESC
    `.execute(executor),
    listJourneyDesigns(projectId, workspaceId, executor)
  ]);

  const focusedDesign = designId ? designs.find(design => design.id === designId) : undefined;
  if (designId && !focusedDesign) throw notFound('Project design');

  const describe = (activity: typeof activities[number]) => ({
    id: activity.id,
    title: activity.title,
    stage: activity.stage,
    kind: activity.kind,
    status: activity.state ?? activity.status,
    description: activity.description.slice(0, 800),
    completion: activity.completionPolicy ?? null,
    waitingOn: activity.waitingOn.map(item => item.title),
    designs: activity.artifacts.slice(0, 5).map(({ title, type }) => ({ title, type })),
    blocker: activity.blockedReason || null,
    missingEvidence: activity.missingEvidence ?? [],
    approval: activity.reviewState
  });
  const next = view.summary.nextAction;
  return {
    profile: view.journey.adaptiveProfile ?? null,
    template: view.journey.templateLabel,
    percent: view.summary.percent,
    stages,
    readiness: view.summary.readiness ?? null,
    nextAction: next ? { activityId: next.activityId, stage: next.stageName, title: next.title, kind: next.kind, reason: next.reason } : null,
    blockers: activities.filter(activity => activity.status === 'blocked').slice(0, 12)
      .map(activity => `${activity.title}: ${activity.blockedReason || 'Marked as blocked'}`),
    pendingApprovals: activities.filter(activity => activity.reviewState === 'pending').slice(0, 10).map(activity => activity.title),
    focusedActivity: focused ? describe(focused) : null,
    focusedDesign: focusedDesign ?? null,
    recentCompletedActivities: activities.filter(activity => (activity.state ?? activity.status) === 'completed').slice(-12).map(describe),
    pendingActivities: activities.filter(activity => (activity.state ?? activity.status) !== 'completed').slice(0, 14).map(describe),
    recentApprovedChanges: changes.rows,
    designs: designs.slice(0, 12),
    designCount: designs.length,
    savedRecords: records.rows
  };
}
