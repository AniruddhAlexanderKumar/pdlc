import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>) {
  await sql`
    CREATE SCHEMA sv_intelligence;
    REVOKE ALL ON SCHEMA sv_intelligence FROM PUBLIC;

    CREATE TABLE sv_intelligence.datasets (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      version integer GENERATED ALWAYS AS IDENTITY UNIQUE,
      scope text NOT NULL CHECK (scope IN ('operational','commercial')),
      section text NOT NULL,
      metric text NOT NULL,
      dimension text NOT NULL,
      cadence text NOT NULL,
      unit text NOT NULL,
      provenance text NOT NULL CHECK (provenance='approved-first-party-aggregate'),
      staged_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
      approved_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
      staged_at timestamptz NOT NULL DEFAULT now(),
      approved_at timestamptz,
      CHECK (approved_by IS NULL OR staged_by IS NULL OR staged_by <> approved_by)
    );
    CREATE INDEX ON sv_intelligence.datasets (scope,section,metric,version) WHERE approved_at IS NOT NULL;
    CREATE TABLE sv_intelligence.cells (
      dataset_id uuid NOT NULL REFERENCES sv_intelligence.datasets(id) ON DELETE CASCADE,
      period date NOT NULL,
      bucket text NOT NULL,
      value numeric(14,4) NOT NULL CHECK (value >= 0),
      PRIMARY KEY (dataset_id,period,bucket)
    );

    CREATE TABLE sv_intelligence.licenses (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      dataset_id uuid NOT NULL REFERENCES sv_intelligence.datasets(id) ON DELETE RESTRICT,
      organization text NOT NULL,
      terms_reference text NOT NULL,
      purpose text NOT NULL CHECK (purpose IN ('analytics','ai-training','ai-evaluation')),
      token_digest text NOT NULL UNIQUE CHECK (token_digest ~ '^[0-9a-f]{64}$'),
      expires_at timestamptz NOT NULL,
      revoked_at timestamptz
    );
    CREATE INDEX ON sv_intelligence.licenses (dataset_id);
    CREATE TABLE sv_intelligence.audit (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      action text NOT NULL,
      dataset_id uuid REFERENCES sv_intelligence.datasets(id) ON DELETE SET NULL,
      license_id uuid REFERENCES sv_intelligence.licenses(id) ON DELETE SET NULL,
      actor_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX ON sv_intelligence.audit (created_at);
    CREATE INDEX ON sv_intelligence.audit (license_id,created_at) WHERE action='licensed-read';

    -- Event contracts and eligibility assertions are prepared without creating individual histories.
    CREATE TABLE sv_intelligence.event_contracts (
      name text PRIMARY KEY, revision integer NOT NULL CHECK (revision > 0), enabled boolean NOT NULL DEFAULT false
    );
    INSERT INTO sv_intelligence.event_contracts (name,revision) VALUES ('feature-used',1),('stage-completed',1),
      ('task-completed',1),('workflow-revised',1),('ai-capability-used',1),('design-iteration-completed',1),
      ('project-category-selected',1),('procurement-category-selected',1);
  `.execute(db);
}
