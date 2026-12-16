import { Router } from 'express';
import { z } from 'zod';
import { auth } from '../auth/session.js';
import { parse, route, shortText, uuid } from '../lib/http.js';
import {
  ADAPTATION_KINDS, listJourneyAdaptations, listRequirementRevisions,
  proposeJourneyAdaptation, proposeRequirementEdit, resolveJourneyAdaptation
} from '../services/journey-adaptation.js';
import { param } from './util.js';

export const journeyAdaptationsRouter = Router();
const proposals = '/projects/:projectId/adaptations';
const requirement = '/projects/:projectId/records/:recordId';
const proposalInput = z.object({
  kind: z.enum(ADAPTATION_KINDS),
  description: shortText(2000).min(1),
  activityId: uuid.optional(),
  recordId: uuid.optional(),
  followUpTitle: shortText(200).min(1).optional(),
  context: z.object({
    field: z.enum(['audience', 'objective', 'schedule', 'resources']),
    value: shortText(120).min(1)
  }).strict().optional(),
  proposedBudget: shortText(300).min(1).optional()
}).strict().refine(input => input.proposedBudget === undefined || input.kind === 'budget', 'A proposed budget requires a budget change');
const requirementInput = z.object({
  label: shortText(200).min(1),
  text: shortText(4000).optional(),
  reason: shortText(2000).optional()
}).strict();

journeyAdaptationsRouter.get(proposals, route(async (req, res) => {
  res.json(await listJourneyAdaptations(auth(req), parse(uuid, param(req, 'projectId'))));
}));

journeyAdaptationsRouter.post(proposals, route(async (req, res) => {
  const proposal = await proposeJourneyAdaptation(auth(req), parse(uuid, param(req, 'projectId')), parse(proposalInput, req.body));
  res.status(201).json(proposal);
}));

journeyAdaptationsRouter.post(`${proposals}/:proposalId/:decision`, route(async (req, res) => {
  const decision = parse(z.enum(['approve', 'reject']), param(req, 'decision'));
  const proposal = await resolveJourneyAdaptation(
    auth(req), parse(uuid, param(req, 'projectId')), parse(uuid, param(req, 'proposalId')),
    decision === 'approve' ? 'approved' : 'rejected'
  );
  res.json(proposal);
}));

journeyAdaptationsRouter.patch(requirement, route(async (req, res) => {
  const proposal = await proposeRequirementEdit(
    auth(req), parse(uuid, param(req, 'projectId')), parse(uuid, param(req, 'recordId')), parse(requirementInput, req.body)
  );
  res.status(201).json(proposal);
}));

journeyAdaptationsRouter.get(`${requirement}/revisions`, route(async (req, res) => {
  res.json(await listRequirementRevisions(auth(req), parse(uuid, param(req, 'projectId')), parse(uuid, param(req, 'recordId'))));
}));
