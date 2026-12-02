import { sql } from 'kysely';
import { db } from '../db/index.js';
import { notFound } from '../lib/http.js';
import { buildJourneyView } from './journey-first.js';

interface SavedRecord {
  activityId: string | null;
  kind: string;
  label: string;
  text: string | null;
  state: string | null;
  filename: string | null;
}

export async function assistantProjectContext(workspaceId: string, projectId: string, activityId?: string) {
  const view = await buildJourneyView(workspaceId, projectId);
  const stages = view.stages.map(stage => ({
    name: stage.name,
    state: stage.state,
    percent: stage.percent
  }));
  const activities = view.stages.flatMap(stage => stage.activities.map(activity => ({ ...activity, stage: stage.name })));
  const focused = activityId ? activities.find(activity => activity.id === activityId) : undefined;
  if (activityId && !focused) throw notFound('Journey activity');

  const [records, profile, changes] = await Promise.all([
    sql<SavedRecord>`
      SELECT r.activity_id AS "activityId", r.kind, r.label,
        left(r.data->>'text', 1000) AS text,
        r.data->>'state' AS state,
        (SELECT v.filename FROM journey_file_versions v WHERE v.record_id = r.id ORDER BY v.sequence DESC LIMIT 1) AS filename
      FROM journey_records r JOIN projects p ON p.id = r.project_id
      WHERE p.id = ${projectId}::uuid AND p.workspace_id = ${workspaceId}::uuid
        AND r.kind IN ('note', 'requirement', 'part', 'test', 'change', 'file', 'release', 'research', 'budget', 'decision')
      ORDER BY (r.activity_id = ${activityId ?? null}::uuid) DESC NULLS LAST, r.updated_at DESC
      LIMIT 32
    `.execute(db),
    sql<{ profile: unknown }>`
      SELECT j.adaptive_profile AS profile FROM project_journeys j JOIN projects p ON p.id = j.project_id
      WHERE p.id = ${projectId}::uuid AND p.workspace_id = ${workspaceId}::uuid
    `.execute(db),
    sql<{ kind: string; description: string }>`
      SELECT DISTINCT ON (a.kind) a.kind, left(a.description, 1000) AS description
      FROM journey_adaptations a JOIN projects p ON p.id = a.project_id
      WHERE p.id = ${projectId}::uuid AND p.workspace_id = ${workspaceId}::uuid AND a.status = 'approved'
      ORDER BY a.kind, a.applied_version DESC
    `.execute(db)
  ]);

  const describe = (activity: typeof activities[number]) => ({
    id: activity.id,
    title: activity.title,
    stage: activity.stage,
    kind: activity.kind,
    status: activity.status,
    description: activity.description.slice(0, 800),
    waitingOn: activity.waitingOn.map(item => item.title),
    designs: activity.artifacts.slice(0, 5).map(({ title, type }) => ({ title, type })),
    blocker: activity.blockedReason || null,
    missingEvidence: activity.missingEvidence ?? [],
    approval: activity.reviewState
  });
  const next = view.summary.nextAction;
  return {
    profile: profile.rows[0]?.profile ?? null,
    template: view.journey.templateLabel,
    percent: view.summary.percent,
    stages,
    readiness: view.summary.readiness ?? null,
    nextAction: next ? { stage: next.stageName, title: next.title, kind: next.kind } : null,
    blockers: activities.filter(activity => activity.status === 'blocked' || activity.waitingOn.length).slice(0, 12)
      .map(activity => `${activity.title}: ${activity.blockedReason || activity.waitingOn.map(item => item.title).join(', ')}`),
    pendingApprovals: activities.filter(activity => activity.reviewState === 'pending').slice(0, 10).map(activity => activity.title),
    focusedActivity: focused ? describe(focused) : null,
    recentCompletedActivities: activities.filter(activity => activity.status === 'completed').slice(-12).map(describe),
    pendingActivities: activities.filter(activity => activity.status !== 'completed').slice(0, 14).map(describe),
    recentApprovedChanges: changes.rows,
    savedRecords: records.rows
  };
}
