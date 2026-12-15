import type { RequestHandler } from 'express';
import { forbidden } from '../lib/http.js';

export const transferMessage = 'Original files and external references are disabled pending security review. Saved records are retained.';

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
