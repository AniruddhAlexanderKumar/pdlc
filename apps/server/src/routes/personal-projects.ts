import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { ADAPTIVE_CATEGORIES, PROJECT_DESTINATIONS } from '@sv/shared';
import { auth, requireRole } from '../auth/session.js';
import { forbidden, parse, route, shortText, uuid } from '../lib/http.js';
import { initializePersonalProject, listPersonalProjects, readPersonalProject, rememberPersonalProject, updatePersonalProject } from '../services/personal-projects.js';
import { param } from './util.js';

export const personalProjectsRouter = Router();

personalProjectsRouter.use((req, res, next) => {
  const actor = auth(req);
  if (actor.workspaceMode !== 'solo' || actor.isDemo) return next(forbidden('Open a personal workspace to use this page.'));
  res.set('Cache-Control', 'no-store');
  next();
});

personalProjectsRouter.get('/', route(async (req, res) => {
  res.json(await listPersonalProjects(auth(req)));
}));

const createLimiter = rateLimit({
  windowMs: 60_000, limit: 12, keyGenerator: req => auth(req).userId,
  standardHeaders: 'draft-8', legacyHeaders: false,
  message: { error: 'Too many product creation requests. Try again in a minute.' }
});
personalProjectsRouter.post('/', requireRole('owner', 'admin'), createLimiter, route(async (req, res) => {
  const body = parse(z.object({
    idea: z.string().max(2000).refine(value => Boolean(value.trim()), 'Describe what you want to build.'),
    category: z.enum(ADAPTIVE_CATEGORIES).optional(), requestId: uuid
  }).strict(), req.body);
  res.status(201).json(await initializePersonalProject(auth(req), body.requestId, body.idea, body.category));
}));

personalProjectsRouter.get('/:projectId', route(async (req, res) => {
  res.json(await readPersonalProject(auth(req), parse(uuid, param(req, 'projectId'))));
}));

personalProjectsRouter.patch('/:projectId', requireRole('owner', 'admin'), route(async (req, res) => {
  const body = parse(z.object({
    name: shortText(120).min(1).optional(), description: shortText(2000).optional(), archived: z.boolean().optional()
  }).strict().refine(value => Object.keys(value).length > 0, 'Specify a change'), req.body);
  res.json(await updatePersonalProject(auth(req), parse(uuid, param(req, 'projectId')), body));
}));

personalProjectsRouter.put('/:projectId/resume', route(async (req, res) => {
  const body = parse(z.object({ destination: z.enum(PROJECT_DESTINATIONS), stepId: uuid.nullable() }).strict(), req.body);
  await rememberPersonalProject(auth(req), parse(uuid, param(req, 'projectId')), body.destination, body.stepId);
  res.sendStatus(204);
}));
