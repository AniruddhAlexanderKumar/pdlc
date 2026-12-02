import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE project_journeys ADD COLUMN adaptation_version integer NOT NULL DEFAULT 1 CHECK (adaptation_version > 0);

    CREATE TABLE journey_adaptations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      kind text NOT NULL CHECK (kind IN ('budget', 'requirement', 'feature', 'technical_problem',
        'customer_feedback', 'market', 'test_failure', 'objective')),
      description text NOT NULL,
      status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
      snapshot jsonb NOT NULL,
      base_version integer NOT NULL CHECK (base_version > 0),
      applied_version integer CHECK (applied_version > base_version),
      created_by uuid REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      resolved_by uuid REFERENCES users(id) ON DELETE SET NULL,
      resolved_at timestamptz,
      added_activity_id uuid REFERENCES journey_activities(id) ON DELETE SET NULL,
      UNIQUE (project_id, applied_version),
      CHECK ((status = 'approved') = (applied_version IS NOT NULL)),
      CHECK ((status = 'pending') = (resolved_at IS NULL))
    );
    CREATE INDEX journey_adaptations_project_idx ON journey_adaptations(project_id, created_at DESC, id);

    CREATE TABLE journey_requirement_revisions (
      record_id uuid NOT NULL REFERENCES journey_records(id) ON DELETE CASCADE,
      version integer NOT NULL CHECK (version > 0),
      label text NOT NULL,
      text text NOT NULL,
      changed_at timestamptz NOT NULL,
      proposal_id uuid REFERENCES journey_adaptations(id) ON DELETE SET NULL,
      PRIMARY KEY (record_id, version)
    );
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    DROP TABLE journey_requirement_revisions;
    DROP TABLE journey_adaptations;
    ALTER TABLE project_journeys DROP COLUMN adaptation_version;
  `.execute(db);
}
