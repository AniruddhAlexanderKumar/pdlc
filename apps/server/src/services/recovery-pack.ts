import { randomBytes } from 'node:crypto';
import { hashToken } from '../auth/crypto.js';
import type { Db } from '../db/index.js';
import { config } from '../config.js';

/**
 * Downloadable account recovery pack.
 *
 * Ten cryptographically random, single-use codes. Only SHA-256 hashes are
 * stored server-side; plaintext exists solely in the one-time register /
 * regenerate response and in the document the user downloads locally.
 * Codes never appear in logs or analytics.
 */

const CODE_COUNT = 10;
// Crockford-style base32 (no I, L, O, U) — 20 random bytes → 32 chars → 160 bits.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export interface RecoveryPack {
  accountId: string;
  accountEmail: string;
  createdAt: string;
  codes: string[];
}

function encodeCode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = ((value << 8) | byte) >>> 0;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out.slice(0, 32);
}

/** User-facing grouping: ABCD-EFGH-… (8 groups of 4). */
function displayCode(raw: string): string {
  return (raw.match(/.{1,4}/g) ?? []).join('-');
}

/** Canonical form used for hashing: uppercase, separators stripped. */
export function normalizeCode(input: string): string {
  return input.toUpperCase().replace(/[^0-9A-Z]/g, '');
}

export function newCode(): { plaintext: string; hash: string } {
  const raw = encodeCode(randomBytes(20));
  return { plaintext: displayCode(raw), hash: hashToken(raw) };
}

/**
 * Invalidates every unused code and issues a fresh pack of ten.
 * Must run inside the transaction that owns the account action.
 */
export async function generateRecoveryPack(trx: Db, userId: string, accountEmail: string): Promise<RecoveryPack> {
  await trx
    .updateTable('recovery_codes')
    .set({ invalidated_at: new Date() })
    .where('user_id', '=', userId)
    .where('used_at', 'is', null)
    .where('invalidated_at', 'is', null)
    .execute();
  const createdAt = new Date();
  const codes: string[] = [];
  for (let i = 0; i < CODE_COUNT; i++) {
    const { plaintext, hash } = newCode();
    codes.push(plaintext);
    await trx.insertInto('recovery_codes').values({ user_id: userId, code_hash: hash, created_at: createdAt }).execute();
  }
  return { accountId: userId, accountEmail, createdAt: createdAt.toISOString(), codes };
}

/**
 * Consumes one unused, unexpired-code exactly once. The guarded UPDATE makes
 * concurrent redemption of the same code a single winner.
 * Returns false for unknown, used, invalidated or mismatched codes.
 */
export async function redeemRecoveryCode(trx: Db, userId: string, code: string): Promise<boolean> {
  const hash = hashToken(normalizeCode(code));
  const marked = await trx
    .updateTable('recovery_codes')
    .set({ used_at: new Date() })
    .where('user_id', '=', userId)
    .where('code_hash', '=', hash)
    .where('used_at', 'is', null)
    .where('invalidated_at', 'is', null)
    .executeTakeFirst();
  return Number(marked.numUpdatedRows) === 1;
}

/** Revokes every unused code (account deactivation, replacement packs). */
export async function invalidateRecoveryCodes(trx: Db, userId: string): Promise<void> {
  await trx
    .updateTable('recovery_codes')
    .set({ invalidated_at: new Date() })
    .where('user_id', '=', userId)
    .where('used_at', 'is', null)
    .where('invalidated_at', 'is', null)
    .execute();
}

/** The locally generated document. Never sent to any third party. */
export function recoveryPackText(pack: RecoveryPack): string {
  const lines = [
    'SOLUTION VELOCITY — ACCOUNT RECOVERY PACK',
    '',
    `Account: ${pack.accountEmail}`,
    `Account identifier: ${pack.accountId}`,
    `Created: ${pack.createdAt}`,
    '',
    `YOUR ${pack.codes.length} RECOVERY CODES (each code works once):`,
    ...pack.codes.map((code, index) => `  ${String(index + 1).padStart(2, ' ')}. ${code}`),
    '',
    'HOW TO RECOVER YOUR ACCOUNT',
    '1. Each recovery code can be used only once. Using a code immediately disables it.',
    `2. Go to ${config.appOrigin}/recover`,
    '3. Enter your account email or account identifier and one unused recovery code.',
    '4. Choose a new password. All other signed-in sessions are signed out.',
    '5. You can then sign in normally with your new password.',
    '',
    'REPLACING THIS PACK',
    '- After signing in, open Settings → Recovery pack and generate a replacement.',
    '- Generating a replacement immediately disables every previous code.',
    '',
    'KEEPING IT SAFE',
    '- Print this page or save the file somewhere private: a password manager or a sealed envelope.',
    '- Do not email it, message it or store it in a shared folder.',
    '- Anyone who has your recovery codes can change your password. Treat them like passwords.',
    '- This pack contains recovery codes only. It never contains your password,',
    '  and your password cannot be read from the system by anyone, including support.',
    '',
    'IF YOU LOSE EVERYTHING',
    '- If you lose both your password and all your recovery codes, account recovery',
    '  may not be possible. There is no backdoor.'
  ];
  return lines.join('\n');
}
