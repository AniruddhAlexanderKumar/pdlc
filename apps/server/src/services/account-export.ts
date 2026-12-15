import { sql } from 'kysely';
import type { AuthContext } from '../auth/session.js';
import { db } from '../db/index.js';
import { forbidden } from '../lib/http.js';

// One snapshot. Never serialize whole rows, shared text, credentials or original bytes.
export async function accountExport(actor: AuthContext) {
  if (actor.isDemo) throw forbidden('Demo accounts cannot export data.');
  const { rows } = await sql<{ payload: unknown }>`
    WITH account AS (
      SELECT u.id, u.name, u.email, u.created_at, u.email_verified_at, u.terms_accepted_at,
             w.id AS workspace_id, w.mode, w.currency, m.role
      FROM users u JOIN memberships m ON m.user_id=u.id
      JOIN workspaces w ON w.id=m.workspace_id
      WHERE u.id=${actor.userId}::uuid AND w.id=${actor.workspaceId}::uuid AND NOT u.is_disabled
    ), personal AS (
      SELECT * FROM account a WHERE mode='solo' AND role='owner'
        AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.workspace_id=a.workspace_id AND m.user_id<>a.id)
    ), projects_owned AS (
      SELECT p.id, p.created_at, p.updated_at, p.archived_at FROM projects p
      JOIN personal a ON p.workspace_id=a.workspace_id AND p.created_by=a.id
    ), designs AS (
      SELECT d.id,d.project_id,d.kind,d.head_revision,d.created_at FROM design_documents d
      JOIN personal a ON d.workspace_id=a.workspace_id AND d.owner_id=a.id
      JOIN projects_owned p ON p.id=d.project_id
    )
    SELECT jsonb_build_object(
      'account',jsonb_build_object('id',a.id,'name',a.name,'email',a.email,
        'createdAt',a.created_at,'verifiedAt',a.email_verified_at,'termsAcceptedAt',a.terms_accepted_at),
      'personalWorkspace',(SELECT jsonb_build_object('id',workspace_id,'currency',currency) FROM personal),
      'projects',ARRAY(SELECT to_jsonb(p) FROM projects_owned p),
      'designs',ARRAY(SELECT to_jsonb(d) FROM designs d),
      'revisions',ARRAY(SELECT jsonb_build_object('designId',r.document_id,'revision',r.revision,'createdAt',r.created_at)
        FROM design_revisions r JOIN designs d ON r.document_id=d.id WHERE r.author_id=a.id),
      'journeyHistory',ARRAY(SELECT jsonb_build_object('projectId',j.project_id,'activityId',j.activity_id,
        'action',j.action,'createdAt',j.created_at) FROM journey_activity_revisions j
        JOIN projects_owned p ON p.id=j.project_id WHERE j.actor_id=a.id)
    ) AS payload FROM account a`.execute(db);
  if (!rows[0]) throw forbidden('Account unavailable.');
  return rows[0].payload;
}
