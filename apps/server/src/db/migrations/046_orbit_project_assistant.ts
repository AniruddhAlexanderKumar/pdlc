import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE projects
      ADD COLUMN IF NOT EXISTS workspace_root TEXT NULL;

    ALTER TABLE assistant_runs
      ADD COLUMN IF NOT EXISTS project_id UUID NULL,
      ADD COLUMN IF NOT EXISTS tokens_used INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS max_tokens_budget INTEGER NOT NULL DEFAULT 64000,
      ADD COLUMN IF NOT EXISTS model_calls_used INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS max_model_calls INTEGER NOT NULL DEFAULT 18,
      ADD COLUMN IF NOT EXISTS sources_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS context_hash TEXT NULL;

    ALTER TABLE assistant_usage
      ADD COLUMN IF NOT EXISTS run_id UUID NULL,
      ADD COLUMN IF NOT EXISTS step_index INTEGER NULL,
      ADD COLUMN IF NOT EXISTS request_kind TEXT NOT NULL DEFAULT 'chat',
      ADD COLUMN IF NOT EXISTS http_status INTEGER NULL,
      ADD COLUMN IF NOT EXISTS retry_count INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS latency_ms INTEGER NULL,
      ADD COLUMN IF NOT EXISTS prompt_tokens INTEGER NULL,
      ADD COLUMN IF NOT EXISTS completion_tokens INTEGER NULL;

    CREATE TABLE IF NOT EXISTS assistant_rate_buckets (
      bucket_key TEXT PRIMARY KEY,
      tokens DOUBLE PRECISION NOT NULL,
      max_tokens DOUBLE PRECISION NOT NULL,
      refill_per_sec DOUBLE PRECISION NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS assistant_usage_created_idx
      ON assistant_usage(created_at DESC);
    CREATE INDEX IF NOT EXISTS assistant_usage_user_created_idx
      ON assistant_usage(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS assistant_runs_status_updated_idx
      ON assistant_runs(status, updated_at DESC);
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    DROP INDEX IF EXISTS assistant_runs_status_updated_idx;
    DROP INDEX IF EXISTS assistant_usage_user_created_idx;
    DROP INDEX IF EXISTS assistant_usage_created_idx;
    DROP TABLE IF EXISTS assistant_rate_buckets;

    ALTER TABLE assistant_usage
      DROP COLUMN IF EXISTS completion_tokens,
      DROP COLUMN IF EXISTS prompt_tokens,
      DROP COLUMN IF EXISTS latency_ms,
      DROP COLUMN IF EXISTS retry_count,
      DROP COLUMN IF EXISTS http_status,
      DROP COLUMN IF EXISTS request_kind,
      DROP COLUMN IF EXISTS step_index,
      DROP COLUMN IF EXISTS run_id;

    ALTER TABLE assistant_runs
      DROP COLUMN IF EXISTS context_hash,
      DROP COLUMN IF EXISTS sources_json,
      DROP COLUMN IF EXISTS max_model_calls,
      DROP COLUMN IF EXISTS model_calls_used,
      DROP COLUMN IF EXISTS max_tokens_budget,
      DROP COLUMN IF EXISTS tokens_used,
      DROP COLUMN IF EXISTS project_id;

    ALTER TABLE projects
      DROP COLUMN IF EXISTS workspace_root;
  `.execute(db);
}
