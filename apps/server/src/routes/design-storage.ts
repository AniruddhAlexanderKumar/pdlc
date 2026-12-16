import { sql } from 'kysely';
import type { AuthContext } from '../auth/session.js';
import type { Db } from '../db/index.js';
import { conflict } from '../lib/http.js';
import { config } from '../config.js';

// All original writes take these transaction locks in the same order. A separate
// READ COMMITTED statement after waiting observes the preceding writer's commit.
export async function checkStorage(trx: Db, actor: AuthContext, project: string | null, bytes: number) {
  if (!bytes) return;
  await sql`SELECT pg_advisory_xact_lock(6101, hashtext(${actor.userId}))`.execute(trx);
  await sql`SELECT pg_advisory_xact_lock(6102, hashtext(${actor.workspaceId}))`.execute(trx);
  const { rows: [used] } = await sql<{personal:number; workspace:number; project:number}>`
    SELECT coalesce(sum(octet_length(original_file)) FILTER (WHERE author_id=${actor.userId}),0) personal,
      coalesce(sum(octet_length(original_file)) FILTER (WHERE d.workspace_id=${actor.workspaceId}),0) workspace,
      coalesce(sum(octet_length(original_file)) FILTER (WHERE d.project_id=${project}),0) project
    FROM design_revisions r JOIN design_documents d ON d.id=r.document_id
    WHERE original_file IS NOT NULL AND (author_id=${actor.userId} OR d.workspace_id=${actor.workspaceId})
  `.execute(trx);
  for (const [scope, limit] of [['personal', config.DESIGN_USER_MIB], ['project', config.DESIGN_PROJECT_MIB],
      ['workspace', config.DESIGN_WORKSPACE_MIB]] as const) {
    if (used[scope] + bytes > limit * 1048576)
      throw conflict(`This revision exceeds the ${scope} file limit of ${limit} MiB. Use a smaller file or contact support. Earlier versions are safe.`);
  }
}
