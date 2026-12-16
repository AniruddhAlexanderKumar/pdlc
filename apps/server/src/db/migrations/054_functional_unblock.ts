import { sql, type Kysely } from 'kysely';

/**
 * Functional unblock:
 *  - recovery_codes: hashed single-use account recovery codes (recovery pack).
 *  - users.recovery_pack_ack_at: the user confirmed they saved the pack.
 *  - design_revisions.file_share_ack_*: explicit confirmation before an
 *    unscanned original becomes downloadable by other workspace members.
 *  - deletion_requests: two-stage account deletion with pending retention.
 *  - journey_file_versions.sha256: content hash for journey evidence files.
 */
export async function up(db: Kysely<unknown>) {
  await sql`
    CREATE TABLE recovery_codes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      code_hash text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      used_at timestamptz,
      invalidated_at timestamptz,
      UNIQUE (user_id, code_hash)
    )`.execute(db);
  await sql`CREATE INDEX ON recovery_codes (user_id)`.execute(db);

  await sql`ALTER TABLE users ADD COLUMN recovery_pack_ack_at timestamptz`.execute(db);

  await sql`ALTER TABLE design_revisions
    ADD COLUMN file_share_ack_at timestamptz,
    ADD COLUMN file_share_ack_by uuid`.execute(db);

  await sql`
    CREATE TABLE deletion_requests (
      user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'completed')),
      requested_at timestamptz NOT NULL DEFAULT now(),
      completed_at timestamptz
    )`.execute(db);

  await sql`ALTER TABLE journey_file_versions ADD COLUMN sha256 text`.execute(db);
}
