import { hashToken, newToken } from '../auth/crypto.js';
import { config } from '../config.js';
import type { Db } from '../db/index.js';
import { mailConfigured, sendTransactionalMail, type MailResult } from '../lib/mailer.js';

// Verification is optional: registration and login never wait for email and
// SMTP is not required to create an account. When mail is configured a
// verification message is still offered; redemption only marks the address
// confirmed — it never gates access.
const VERIFICATION_HOURS = 24;

export function emailVerificationEnforced(): boolean {
  return false;
}

export interface IssuedVerification {
  token: string;
  expiresInHours: number;
}

/** Creates a fresh single-use verification token, replacing any outstanding ones. */
export async function issueEmailVerification(db: Db, userId: string): Promise<IssuedVerification> {
  const { token, hash } = newToken();
  await db.deleteFrom('email_verifications').where('user_id', '=', userId).where('used_at', 'is', null).execute();
  await db
    .insertInto('email_verifications')
    .values({ user_id: userId, token_hash: hash, expires_at: new Date(Date.now() + VERIFICATION_HOURS * 3600_000) })
    .execute();
  return { token, expiresInHours: VERIFICATION_HOURS };
}

export function verificationText(name: string, token: string): string {
  const url = `${config.appOrigin}/verify-email#${token}`;
  return [
    `Hello ${name},`,
    '',
    'Confirm the email address for your Solution Velocity account by opening this link:',
    '',
    url,
    '',
    `The link can be used once and expires in ${VERIFICATION_HOURS} hours.`,
    'If you did not create a Solution Velocity account, you can ignore this message.',
    '',
    'Solution Velocity'
  ].join('\n');
}

/** Mails an already-issued token. Kept separate so the token can be written inside a transaction. */
export async function deliverVerificationEmail(address: string, name: string, token: string): Promise<MailResult> {
  return sendTransactionalMail(address, 'Confirm your Solution Velocity email address', verificationText(name, token));
}

/** Issues a token and mails it. Returns the delivery result so callers can react. */
export async function sendEmailVerification(db: Db, user: { id: string; email: string; name: string }): Promise<{ mail: MailResult; enforcement: boolean }> {
  if (!mailConfigured()) return { mail: 'unavailable', enforcement: emailVerificationEnforced() };
  const { token } = await db.transaction().execute(async trx => {
    await trx.selectFrom('users').select('id').where('id', '=', user.id).forUpdate().executeTakeFirstOrThrow();
    return issueEmailVerification(trx, user.id);
  });
  const mail = await sendTransactionalMail(user.email, 'Confirm your Solution Velocity email address', verificationText(user.name, token));
  if (mail !== 'sent') {
    // Never keep a token the user cannot receive.
    await db.deleteFrom('email_verifications').where('token_hash', '=', hashToken(token)).where('used_at', 'is', null).execute();
  }
  return { mail, enforcement: emailVerificationEnforced() };
}

export interface ConsumedVerification {
  userId: string;
}

/** Redeems a verification token exactly once. Throws an HttpError-compatible result via null. */
export async function redeemEmailVerification(db: Db, token: string): Promise<ConsumedVerification | null> {
  const hash = hashToken(token);
  return db.transaction().execute(async (trx) => {
    const candidate = await trx.selectFrom('email_verifications').select('user_id').where('token_hash', '=', hash).executeTakeFirst();
    if (!candidate) return null;
    const user = await trx.selectFrom('users').select('id').where('id', '=', candidate.user_id)
      .where('is_disabled', '=', false).forUpdate().executeTakeFirst();
    if (!user) return null;
    const row = await trx
      .selectFrom('email_verifications')
      .select(['id', 'user_id'])
      .where('token_hash', '=', hash)
      .where('used_at', 'is', null)
      .where('expires_at', '>', new Date())
      .forUpdate()
      .executeTakeFirst();
    if (!row) return null;
    const marked = await trx
      .updateTable('email_verifications')
      .set({ used_at: new Date() })
      .where('id', '=', row.id)
      .where('used_at', 'is', null)
      .executeTakeFirst();
    if (Number(marked.numUpdatedRows) !== 1) return null;
    await trx.updateTable('users').set({ email_verified_at: new Date(), verification_pending: false }).where('id', '=', row.user_id).execute();
    return { userId: row.user_id };
  });
}
