import {sql,type Kysely} from 'kysely';

export async function up(db:Kysely<unknown>) {
  await sql`
    ALTER TABLE design_revisions ADD COLUMN original_file bytea CHECK(octet_length(original_file) BETWEEN 1 AND 10485760);
    CREATE TABLE design_review_events (
      id bigserial PRIMARY KEY, document_id uuid NOT NULL, revision integer NOT NULL,
      actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
      action text NOT NULL CHECK(action IN ('submit','approve','changes','resolve')),
      reason text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
      FOREIGN KEY(document_id,revision) REFERENCES design_revisions(document_id,revision) ON DELETE CASCADE
    );
    CREATE INDEX design_review_history ON design_review_events(document_id,revision,id);
  `.execute(db);
}
