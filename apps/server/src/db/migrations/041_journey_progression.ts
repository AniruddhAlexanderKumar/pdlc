import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE journey_activities ADD COLUMN skip_reason text;
    ALTER TABLE journey_dependencies ADD COLUMN is_required boolean NOT NULL DEFAULT false;
    CREATE TABLE journey_activity_revisions (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      activity_id uuid REFERENCES journey_activities(id) ON DELETE SET NULL,
      actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
      action text NOT NULL,
      detail text NOT NULL,
      snapshot jsonb NOT NULL DEFAULT '{}',
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX journey_activity_revisions_activity_idx
      ON journey_activity_revisions (project_id, activity_id, id DESC);
    ALTER TABLE journey_records DROP CONSTRAINT journey_records_kind_check;
    ALTER TABLE journey_records ADD CONSTRAINT journey_records_kind_check
      CHECK (kind IN ('note','requirement','part','test','change','file','diagram','sketch','model','release','research','budget','decision'));
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    UPDATE journey_records SET kind='note', label=label || ' (' || kind || ' ' || id || ')'
      WHERE kind IN ('research','budget','decision');
    ALTER TABLE journey_records DROP CONSTRAINT journey_records_kind_check;
    ALTER TABLE journey_records ADD CONSTRAINT journey_records_kind_check
      CHECK (kind IN ('note','requirement','part','test','change','file','diagram','sketch','model','release'));
    DROP TABLE journey_activity_revisions;
    ALTER TABLE journey_dependencies DROP COLUMN is_required;
    ALTER TABLE journey_activities DROP COLUMN skip_reason;
  `.execute(db);
}
