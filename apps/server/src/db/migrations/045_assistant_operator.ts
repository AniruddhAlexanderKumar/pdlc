import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE assistant_conversations
      ADD COLUMN mode TEXT NOT NULL DEFAULT 'workspace'
        CHECK (mode IN ('workspace', 'operator')),
      ADD COLUMN operator_policy TEXT NOT NULL DEFAULT 'autonomous'
        CHECK (operator_policy IN ('autonomous', 'supervised', 'read_only'));

    CREATE TABLE assistant_runs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      conversation_id UUID NOT NULL REFERENCES assistant_conversations(id) ON DELETE CASCADE,
      workspace_id UUID NOT NULL,
      user_id UUID NOT NULL,
      user_message_id UUID NULL,
      assistant_message_id UUID NULL,
      mode TEXT NOT NULL CHECK (mode IN ('workspace', 'operator')),
      policy TEXT NOT NULL CHECK (policy IN ('autonomous', 'supervised', 'read_only')),
      status TEXT NOT NULL CHECK (status IN ('running', 'awaiting_approval', 'completed', 'failed', 'aborted')),
      step_count INTEGER NOT NULL DEFAULT 0,
      max_steps INTEGER NOT NULL DEFAULT 25,
      model_messages_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      pending_approval_json JSONB NULL,
      environment_snapshot_json JSONB NULL,
      summary TEXT NULL,
      error TEXT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      completed_at TIMESTAMPTZ NULL
    );

    CREATE INDEX assistant_runs_conversation_idx
      ON assistant_runs(conversation_id, created_at DESC);
    CREATE INDEX assistant_runs_workspace_status_idx
      ON assistant_runs(workspace_id, status);

    CREATE TABLE assistant_tool_calls (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      run_id UUID NOT NULL REFERENCES assistant_runs(id) ON DELETE CASCADE,
      conversation_id UUID NOT NULL REFERENCES assistant_conversations(id) ON DELETE CASCADE,
      workspace_id UUID NOT NULL,
      user_id UUID NOT NULL,
      step_index INTEGER NOT NULL,
      tool_call_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('system', 'filesystem', 'shell', 'process', 'database', 'network', 'git', 'workspace', 'mcp')),
      risk_level TEXT NOT NULL CHECK (risk_level IN ('read', 'write_reversible', 'destructive_or_external')),
      arguments_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      status TEXT NOT NULL CHECK (status IN ('running', 'awaiting_approval', 'approved', 'denied', 'succeeded', 'failed')),
      result_json JSONB NULL,
      error_text TEXT NULL,
      backup_path TEXT NULL,
      duration_ms INTEGER NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      completed_at TIMESTAMPTZ NULL
    );

    CREATE INDEX assistant_tool_calls_run_idx
      ON assistant_tool_calls(run_id, step_index, created_at);
    CREATE INDEX assistant_tool_calls_workspace_idx
      ON assistant_tool_calls(workspace_id, created_at DESC);

    ALTER TABLE assistant_messages
      ADD COLUMN run_id UUID NULL;
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE assistant_messages DROP COLUMN IF EXISTS run_id;
    DROP TABLE IF EXISTS assistant_tool_calls;
    DROP TABLE IF EXISTS assistant_runs;
    ALTER TABLE assistant_conversations
      DROP COLUMN IF EXISTS operator_policy,
      DROP COLUMN IF EXISTS mode;
  `.execute(db);
}
