import { adaptiveProfileSchema } from '@sv/shared';
import { sql } from 'kysely';
import { z } from 'zod';
import type { AuthContext } from '../auth/session.js';
import { db, type Db } from '../db/index.js';
import { conflict, forbidden, notFound, shortText, uuid } from '../lib/http.js';
import { appendJourneyRevision, lockJourneyProject } from './journey-progression.js';
import { listJourneyDesigns } from './journey-records.js';

export const traceInput = z.object({
  requirementId: uuid, designId: uuid, decision: shortText(800).min(1),
  requirementVersion: z.number().int().positive(), designRevision: z.number().int().positive(),
  previous: z.string().regex(/^\d{1,20}$/).nullable()
}).strict();
type Decision = z.infer<typeof traceInput>;

// Audit events pin both versions. They are annotations, never completion evidence.
export async function projectTrace(trx: Db, workspaceId: string, projectId: string) {
  const project = await trx.selectFrom('projects').select('id').where('workspace_id','=',workspaceId)
    .where('id','=',projectId).executeTakeFirst();
  if (!project) throw notFound('Project');
  const requirements = await sql<{id:string; label:string; version:number; activityId:string|null; state:string; text:string}>`
    SELECT r.id, r.label, r.activity_id AS "activityId", r.data->>'state' AS state,
      left(r.data->>'text', 800) AS text,
      coalesce((SELECT max(v.version) FROM journey_requirement_revisions v WHERE v.record_id=r.id),1) AS version
    FROM journey_records r WHERE r.project_id=${projectId}::uuid AND r.kind='requirement'
    ORDER BY r.updated_at DESC, r.id`.execute(trx);
  const designs = await listJourneyDesigns(projectId,workspaceId,trx);
  const events = await sql<{id:string; link:Decision & { requirementLabel?: string; designLabel?: string }}>`
    SELECT latest.id::text, latest.link FROM (
      SELECT DISTINCT ON (snapshot#>>'{evidence,requirementId}',snapshot#>>'{evidence,designId}')
        id, snapshot->'evidence' AS link FROM journey_activity_revisions
      WHERE project_id=${projectId}::uuid AND action='design_decision'
      ORDER BY snapshot#>>'{evidence,requirementId}',snapshot#>>'{evidence,designId}',id DESC
    ) latest ORDER BY latest.id DESC`.execute(trx);
  const byRequirement = new Map(requirements.rows.map(r => [r.id,r]));
  const byDesign = new Map(designs.map(d => [d.id,d]));
  const links = events.rows.flatMap(({id,link}) => {
    const requirement = byRequirement.get(link.requirementId);
    const design = byDesign.get(link.designId);
    if (!requirement) return [];
    return [{ id, ...link, requirement: link.requirementLabel ?? requirement.label,
      currentRequirementVersion: requirement.version, currentDesignRevision: design?.revision,
      design: link.designLabel ?? design?.label ?? 'Unavailable design',
      needsReview: requirement.version !== link.requirementVersion || design?.revision !== link.designRevision }];
  });
  const pending = await sql<{count:number}>`SELECT count(*)::int AS count FROM journey_adaptations
    WHERE project_id=${projectId}::uuid AND status='pending'`.execute(trx);
  const journey = await trx.selectFrom('project_journeys').select('adaptive_profile')
    .where('project_id', '=', projectId).executeTakeFirst();
  const profile = adaptiveProfileSchema.safeParse(journey?.adaptive_profile).data;
  return { category: profile?.category, subsystems: profile?.subsystems, source: profile?.provenance?.category, requirements: requirements.rows, designs, links, pending: pending.rows[0].count };
}

export async function recordDesignDecision(actor: AuthContext, projectId: string, input: Decision) {
  if (actor.role !== 'owner' && actor.role !== 'admin') throw forbidden('An owner or admin must confirm design decisions.');
  return db.transaction().execute(async trx => {
    await lockJourneyProject(trx,actor.workspaceId,projectId);
    const trace = await projectTrace(trx,actor.workspaceId,projectId);
    const requirement = trace.requirements.find(r => r.id === input.requirementId);
    const design = trace.designs.find(d => d.id === input.designId);
    if (!requirement?.activityId || !design) throw notFound('Project requirement or design');
    const prior = trace.links.find(l => l.requirementId === requirement.id && l.designId === design.id);
    if (design.revision !== input.designRevision || requirement.version !== input.requirementVersion)
      throw conflict('A version changed. Refresh and review both records.');
    if (prior && !prior.needsReview && prior.decision === input.decision) return { saved: true };
    if ((prior?.id ?? null) !== input.previous) throw conflict('Another reviewer saved a decision. Refresh before continuing.');
    await appendJourneyRevision(trx, { projectId, activityId: requirement.activityId, actorId: actor.userId,
      action: 'design_decision', evidence: { ...input, requirementLabel: requirement.label, designLabel: design.label },
      detail: `${requirement.label} v${requirement.version} · ${design.label} v${design.revision} · ${input.decision}` });
    return { saved: true };
  });
}
