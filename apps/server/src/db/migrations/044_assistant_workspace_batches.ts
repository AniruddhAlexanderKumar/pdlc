import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE assistant_actions DROP CONSTRAINT assistant_actions_kind_check;
    ALTER TABLE assistant_actions ADD CONSTRAINT assistant_actions_kind_check
      CHECK (kind IN ('create_project','create_issue','update_issue_status','update_issue_priority','workspace_batch'));
  `.execute(db);
}
