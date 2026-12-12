import { existsSync } from 'node:fs';
import path from 'node:path';
import type { RequestHandler } from 'express';

const publicFiles = new Map([
  ['/', 'pre-launch/index.html'],
  ['/pre-launch/launch.css', 'pre-launch/launch.css'],
  ['/pre-launch/countdown.js', 'pre-launch/countdown.js'],
  ['/solution-velocity-logo.png', 'solution-velocity-logo.png'],
  ['/favicon.svg', 'favicon.svg']
]);

export function preLaunchGate(webDist: string | undefined): RequestHandler {
  const ready = webDist && Array.from(publicFiles.values()).every((file) => existsSync(path.join(webDist, file)));

  return (req, res, next) => {
    const isRead = req.method === 'GET' || req.method === 'HEAD';
    if (isRead && req.path === '/api/health') return next();

    res.set('Cache-Control', 'no-store');
    res.set('Referrer-Policy', 'no-referrer');

    if (!isRead || /^\/api(?:\/|$)/i.test(req.path)) {
      res.status(503).json({ error: 'Solution Velocity is preparing to launch.' });
      return;
    }

    if (!webDist || !ready) {
      res.status(503).type('text').send('Solution Velocity is preparing to launch.');
      return;
    }

    const file = publicFiles.get(req.path);
    if (file) res.sendFile(file, { root: webDist, cacheControl: false });
    else res.redirect(307, '/');
  };
}
