import type { RequestHandler } from 'express';
import { forbidden } from '../lib/http.js';

export const transferMessage = 'Original files and external references are disabled pending security review. Saved records are retained.';

// Applied to every upload/download of user-provided files. Format validation
// checks structure and blocks executables; it does NOT certify files malware-free.
export const FILE_WARNING =
  'This file was provided by a user. It has been checked against the supported format list, ' +
  'but it has not undergone antivirus certification. Download only if you trust the sender.';

export const FILE_WARNING_ACK_PROMPT =
  'I understand this file has not undergone antivirus certification and I choose to share it with project members.';

// No runtime override. Register before raw parsers and storage handlers.
export const denyTransfer: RequestHandler = (_req, res) => {
  res.set('Cache-Control', 'no-store').status(403).json({ error: transferMessage, code: 'transfer_disabled' });
};

export function rejectEmbeddedImage(source: unknown) {
  // Walk both standalone sources and nested release snapshots.
  const pending = [source];
  while (pending.length) {
    const item = pending.pop();
    if (!item || typeof item !== 'object') continue;
    if (Object.hasOwn(item, 'image')) throw forbidden(transferMessage);
    for (const child of Object.values(item)) pending.push(child);
  }
}

/** Strip anything that could manipulate a Content-Disposition value. */
export function safeDownloadName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'file';
  const cleaned = base.replace(/[\x00-\x1f\x7f"\\]/g, '').replace(/^\.+/, '').trim();
  return cleaned.length ? cleaned.slice(0, 120) : 'file';
}
