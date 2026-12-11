import { sql, type Kysely } from 'kysely';

/**
 * Phase 1 project-centric foundation:
 *  - idempotency_key: lets the client pass a stable key so a duplicated
 *    "Create product" submission (refresh, double click, retry) can never
 *    create two projects. NULL for projects created without a key.
 *  - archived_at: soft archive/restore for minimal project management
 *    (rename / edit / archive / restore). Archived projects keep every
 *    associated Journey, design and conversation record.
 */
export async function up(db: Kysely<unknown>) {
  await sql`
    ALTER TABLE projects
      ADD COLUMN idempotency_key varchar(120) UNIQUE,
      ADD COLUMN archived_at timestamptz;
    CREATE INDEX projects_workspace_archived_idx ON projects (workspace_id, archived_at);
  `.execute(db);
}

export async function down(db: Kysely<unknown>) {
  await sql`
    ALTER TABLE projects
      DROP COLUMN idempotency_key,
      DROP COLUMN archived_at;
  `.execute(db);
}
