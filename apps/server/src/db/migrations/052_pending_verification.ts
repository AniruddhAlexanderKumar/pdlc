import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>) {
  // Only registrations explicitly enrolled in verification acquire this obligation.
  await sql`ALTER TABLE users ADD COLUMN verification_pending boolean NOT NULL DEFAULT false`.execute(db);
}
