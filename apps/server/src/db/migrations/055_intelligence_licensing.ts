import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>) {
  await sql`
    CREATE TABLE sv_intelligence.category_permissions (
      user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
      notice_version text NOT NULL DEFAULT 'category-analytics-v1',
      granted_at timestamptz NOT NULL DEFAULT now(),
      expires_at timestamptz NOT NULL DEFAULT now() + interval '1 year',
      PRIMARY KEY (user_id, workspace_id)
    );
    CREATE TABLE sv_intelligence.receipts (
      license_id uuid PRIMARY KEY REFERENCES sv_intelligence.licenses(id),
      reference text NOT NULL UNIQUE,
      usd_cents integer NOT NULL CHECK (usd_cents > 0),
      recorded_at timestamptz NOT NULL DEFAULT now(),
      recorded_by uuid REFERENCES public.users(id) ON DELETE SET NULL
    );
    ALTER TABLE sv_intelligence.datasets ADD COLUMN withdrawn_at timestamptz;
  `.execute(db);
}
