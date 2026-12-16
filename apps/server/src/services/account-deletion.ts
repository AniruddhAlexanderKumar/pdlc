import type { Db } from '../db/index.js';
import { config } from '../config.js';
import { badRequest, conflict, HttpError, unauthorized } from '../lib/http.js';
import { verifyPassword } from '../auth/crypto.js';
import { invalidateRecoveryCodes } from './recovery-pack.js';

/**
 * Two-stage account deletion.
 *
 * Stage 1 (user): review consequences → download export → confirm password →
 * request deletion. Stage 2 (system): the account is deactivated immediately —
 * sessions revoked, login blocked, recovery codes revoked, shared projects of
 * other members untouched. The request stays 'pending' until an administrator
 * completes it under an approved retention policy (no retention period is
 * invented here; completion is opt-in via DELETION_COMPLETION_ENABLED).
 */

export const DELETION_CONSEQUENCES = [
  'Your account is deactivated immediately: you cannot sign in and every signed-in device is signed out.',
  'Your recovery codes stop working.',
  'Projects you share with other members stay available to those members.',
  'Projects only you own stay in place while your deletion request is pending; they are not given to anyone else without explicit authorization.',
  'Your personal data export remains available to you until the request is completed.',
  'Completion of irreversible removal happens only after an administrator approves the applicable retention policy.'
] as const;

export async function requestAccountDeletion(trx: Db, userId: string, password: string): Promise<{ requestedAt: string }> {
  const user = await trx
    .selectFrom('users')
    .select(['id', 'password_hash', 'is_disabled'])
    .where('id', '=', userId)
    .executeTakeFirst();
  if (!user || user.is_disabled) throw unauthorized();
  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) throw badRequest('The password you entered is not correct.');

  const existing = await trx
    .selectFrom('deletion_requests')
    .select(['requested_at', 'state'])
    .where('user_id', '=', userId)
    .executeTakeFirst();
  if (existing) {
    if (existing.state === 'completed') throw conflict('This account has already been deleted.');
    throw conflict('A deletion request is already pending for this account.');
  }

  await trx
    .insertInto('deletion_requests')
    .values({ user_id: userId, state: 'pending', requested_at: new Date() })
    .execute();
  // Deactivate first: no login, no sessions, no recovery codes.
  await trx.updateTable('users').set({ is_disabled: true }).where('id', '=', userId).execute();
  await trx.deleteFrom('sessions').where('user_id', '=', userId).execute();
  await invalidateRecoveryCodes(trx, userId);
  return { requestedAt: new Date().toISOString() };
}

export type DeletionStatus = { state: 'none' } | { state: 'pending'; requestedAt: string } | { state: 'completed'; requestedAt: string };

export async function deletionStatus(db: Db, userId: string): Promise<DeletionStatus> {
  const row = await db
    .selectFrom('deletion_requests')
    .select(['state', 'requested_at'])
    .where('user_id', '=', userId)
    .executeTakeFirst();
  if (!row) return { state: 'none' };
  return row.state === 'completed'
    ? { state: 'completed', requestedAt: row.requested_at.toISOString() }
    : { state: 'pending', requestedAt: row.requested_at.toISOString() };
}

/**
 * Status for a deactivated account without a session: requires the password so
 * the endpoint cannot be used to discover who has a pending request.
 */
export async function deletionStatusWithPassword(db: Db, email: string, password: string): Promise<DeletionStatus | null> {
  const user = await db
    .selectFrom('users')
    .select(['id', 'password_hash'])
    .where('email', '=', email)
    .executeTakeFirst();
  if (!user) return null;
  if (!(await verifyPassword(password, user.password_hash))) return null;
  return deletionStatus(db, user.id);
}

/**
 * Irreversible completion. Only reachable when the operator has approved a
 * retention policy (DELETION_COMPLETION_ENABLED=true). Destroys credentials and
 * personal identifiers; keeps project/membership/audit rows so other people's
 * work and history stay intact.
 */
export async function completeAccountDeletion(trx: Db, userId: string): Promise<void> {
  if (!config.DELETION_COMPLETION_ENABLED) {
    throw new HttpError(409, 'Retention policy is not approved yet. The request stays pending.', 'retention_policy_pending');
  }
  const request = await trx
    .selectFrom('deletion_requests')
    .select('state')
    .where('user_id', '=', userId)
    .forUpdate()
    .executeTakeFirst();
  if (!request) throw badRequest('No deletion request for this account.');
  if (request.state === 'completed') throw conflict('This deletion request is already completed.');

  // Destroy identity and credentials; never touch shared project records.
  await trx
    .updateTable('users')
    .set({
      email: `deleted+${userId}@deleted.invalid`,
      name: 'Deleted account',
      password_hash: `deleted:${userId}`,
      is_disabled: true,
      verification_pending: false,
      email_verified_at: null,
      recovery_pack_ack_at: null,
      failed_logins: 0,
      locked_until: null
    })
    .where('id', '=', userId)
    .execute();
  await trx.deleteFrom('sessions').where('user_id', '=', userId).execute();
  await trx.deleteFrom('email_verifications').where('user_id', '=', userId).execute();
  await trx.deleteFrom('password_resets').where('user_id', '=', userId).execute();
  await trx.deleteFrom('recovery_codes').where('user_id', '=', userId).execute();
  await trx
    .updateTable('deletion_requests')
    .set({ state: 'completed', completed_at: new Date() })
    .where('user_id', '=', userId)
    .execute();
}
