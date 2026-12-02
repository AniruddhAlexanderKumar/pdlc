import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE project_journeys ADD COLUMN adaptive_profile jsonb;
    ALTER TABLE journey_activities ADD COLUMN adaptive_key text;
    ALTER TABLE journey_activities ADD COLUMN completion_policy jsonb;
    CREATE UNIQUE INDEX journey_activities_adaptive_key_idx
      ON journey_activities (project_id, adaptive_key) WHERE adaptive_key IS NOT NULL;

    CREATE TABLE journey_onboarding_proposals (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      proposal jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours'
    );
    CREATE INDEX journey_onboarding_proposals_expiry_idx
      ON journey_onboarding_proposals (expires_at);
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    DROP TABLE journey_onboarding_proposals;
    DROP INDEX journey_activities_adaptive_key_idx;
    ALTER TABLE journey_activities DROP COLUMN completion_policy, DROP COLUMN adaptive_key;
    ALTER TABLE project_journeys DROP COLUMN adaptive_profile;
  `.execute(db);
}
