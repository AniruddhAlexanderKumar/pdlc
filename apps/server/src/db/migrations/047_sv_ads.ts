import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>) {
  await sql`
    CREATE SCHEMA sv_ads;
    CREATE TABLE sv_ads.controls (
      id boolean PRIMARY KEY DEFAULT true CHECK (id),
      stopped boolean NOT NULL DEFAULT true,
      restricted_categories text[] NOT NULL DEFAULT '{}'
    );
    INSERT INTO sv_ads.controls DEFAULT VALUES;

    CREATE TABLE sv_ads.placements (
      key text PRIMARY KEY CHECK (key IN ('journey-stage','action-card','procurement','design-resources','supplier-discovery','assistant-resources')),
      enabled boolean NOT NULL DEFAULT false,
      frequency_limit integer NOT NULL DEFAULT 1 CHECK (frequency_limit BETWEEN 1 AND 20)
    );
    INSERT INTO sv_ads.placements (key) VALUES ('journey-stage'), ('action-card'), ('procurement'),
      ('design-resources'), ('supplier-discovery'), ('assistant-resources');

    CREATE TABLE sv_ads.advertisers (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      workspace_id uuid NOT NULL UNIQUE REFERENCES public.workspaces(id) ON DELETE CASCADE,
      business_name text NOT NULL,
      status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','suspended'))
    );
    CREATE TABLE sv_ads.supplier_profiles (
      advertiser_id uuid PRIMARY KEY REFERENCES sv_ads.advertisers(id) ON DELETE CASCADE,
      public_website text,
      categories text[] NOT NULL DEFAULT '{}'
    );
    CREATE TABLE sv_ads.campaigns (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      advertiser_id uuid NOT NULL REFERENCES sv_ads.advertisers(id) ON DELETE CASCADE,
      name text NOT NULL,
      status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','approved','suspended','rejected')),
      starts_at timestamptz NOT NULL,
      ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
      targeting jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(targeting) = 'object'),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX ON sv_ads.campaigns (advertiser_id, created_at DESC);
    CREATE INDEX ON sv_ads.campaigns (starts_at, ends_at) WHERE status = 'approved';
    CREATE TABLE sv_ads.campaign_placements (
      campaign_id uuid REFERENCES sv_ads.campaigns(id) ON DELETE CASCADE,
      placement_key text REFERENCES sv_ads.placements(key),
      PRIMARY KEY (campaign_id, placement_key)
    );
    CREATE INDEX ON sv_ads.campaign_placements (placement_key, campaign_id);
    CREATE TABLE sv_ads.creatives (
      campaign_id uuid PRIMARY KEY REFERENCES sv_ads.campaigns(id) ON DELETE CASCADE,
      headline text NOT NULL,
      description text NOT NULL,
      destination text NOT NULL CHECK (destination LIKE 'https://%')
    );
    CREATE TABLE sv_ads.pricing (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      model text NOT NULL CHECK (model IN ('cpm','cpc','cpl','cpa','affiliate','fixed','subscription','category')),
      currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
      unit_amount_minor integer NOT NULL CHECK (unit_amount_minor >= 0),
      effective_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE sv_ads.budgets (
      campaign_id uuid PRIMARY KEY REFERENCES sv_ads.campaigns(id) ON DELETE CASCADE,
      currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
      ceiling_minor integer NOT NULL CHECK (ceiling_minor > 0),
      pricing_id uuid REFERENCES sv_ads.pricing(id)
    );
    CREATE TABLE sv_ads.billing_records (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      campaign_id uuid NOT NULL REFERENCES sv_ads.campaigns(id) ON DELETE RESTRICT,
      pricing_id uuid NOT NULL REFERENCES sv_ads.pricing(id),
      amount_minor integer NOT NULL CHECK (amount_minor >= 0),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE sv_ads.eligibility (
      workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
      user_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
      -- Store a verified status only, never a date of birth or identity evidence.
      adult_business_verified boolean NOT NULL DEFAULT false,
      excluded boolean NOT NULL DEFAULT true,
      contextual_consent boolean NOT NULL DEFAULT false,
      measurement_consent boolean NOT NULL DEFAULT false,
      expires_at timestamptz NOT NULL,
      PRIMARY KEY (workspace_id,user_id)
    );
    CREATE INDEX ON sv_ads.eligibility (expires_at);
    CREATE TABLE sv_ads.moderation (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      campaign_id uuid NOT NULL REFERENCES sv_ads.campaigns(id) ON DELETE CASCADE,
      actor_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
      decision text NOT NULL CHECK (decision IN ('approved','suspended','rejected')),
      reason text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE sv_ads.audit (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      actor_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
      action text NOT NULL,
      subject text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX ON sv_ads.audit (created_at);
    CREATE TABLE sv_ads.events (
      id uuid PRIMARY KEY,
      campaign_id uuid NOT NULL REFERENCES sv_ads.campaigns(id) ON DELETE CASCADE,
      placement_key text NOT NULL REFERENCES sv_ads.placements(key),
      kind text NOT NULL CHECK (kind IN ('impression','click')),
      impression_id uuid UNIQUE REFERENCES sv_ads.events(id) ON DELETE CASCADE,
      CHECK ((kind='click') = (impression_id IS NOT NULL)),
      occurred_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX ON sv_ads.events (occurred_at);
    CREATE INDEX ON sv_ads.events (campaign_id, occurred_at);
    CREATE TABLE sv_ads.referrals (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      event_id uuid NOT NULL REFERENCES sv_ads.events(id) ON DELETE CASCADE,
      kind text NOT NULL CHECK (kind IN ('lead','acquisition','affiliate')),
      authorized_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE VIEW sv_ads.performance AS SELECT campaign_id, placement_key, kind,
      date_trunc('day', occurred_at AT TIME ZONE 'UTC')::date AS day, count(*) AS total
      FROM sv_ads.events
      WHERE occurred_at < date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
      GROUP BY 1,2,3,4 HAVING count(*) >= 20;
  `.execute(db);
}
