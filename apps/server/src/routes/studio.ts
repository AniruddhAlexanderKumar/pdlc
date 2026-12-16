import { denyTransfer, transferMessage } from './file-policy.js';
import { Router } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import { auth } from '../auth/session.js';
import { db } from '../db/index.js';
import { badRequest, forbidden, notFound, parse, route, shortText, uuid } from '../lib/http.js';
import { lockJourneyProject } from '../services/journey-progression.js';
import { param } from './util.js';

export const studioRouter = Router();
studioRouter.get('/projects/:projectId/concepts/:id/image', denyTransfer);
const image = z.string().max(120_000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/).refine(value => {
  const bytes = Buffer.from(value.slice('data:image/jpeg;base64,'.length),'base64');
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff && bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9;
}).nullable();
const concept = z.object({
  title: shortText(100).min(1), notes: shortText(1800),
  color: z.string().regex(/^#[0-9a-f]{6}$/i), lane: z.enum(['ideas','review','selected']),
  designId: uuid.nullable(), revision: z.number().int().positive().nullable(), image: image.default(null)
}).strict().refine(value => (value.designId === null) === (value.revision === null));
const base = '/projects/:projectId/concepts';

studioRouter.use((_req, res, next) => { res.set('Cache-Control','no-store'); next(); });
studioRouter.get(base, route(async (req,res) => {
  const project = parse(uuid,param(req,'projectId'));
  const actor = auth(req);
  if (!await db.selectFrom('projects').select('id').where('id','=',project).where('workspace_id','=',actor.workspaceId).executeTakeFirst()) throw notFound('Project');
  const { rows } = await sql`
    SELECT c.id,c.title,c.notes,c.color,c.lane,c.image IS NOT NULL AS "hasImage",c.design_id AS "designId",c.revision,d.title AS "designTitle",
      u.name AS author,(c.author_id=${actor.userId}::uuid OR ${actor.role !== 'member'}) AS "canEdit"
    FROM studio_concepts c LEFT JOIN users u ON u.id=c.author_id LEFT JOIN design_documents d ON d.id=c.design_id
    WHERE c.project_id=${project}::uuid ORDER BY c.updated_at DESC,c.id
  `.execute(db);
  res.json(rows);
}));
studioRouter.get(base + '/:id/image', route(async (req,res) => {
  const project = parse(uuid,param(req,'projectId'));
  const id = parse(uuid,param(req,'id'));
  const {rows:[card]} = await sql<{image:string|null}>`
    SELECT c.image FROM studio_concepts c JOIN projects p ON p.id=c.project_id
    WHERE c.id=${id}::uuid AND c.project_id=${project}::uuid AND p.workspace_id=${auth(req).workspaceId}::uuid
  `.execute(db);
  if (!card?.image) throw notFound('Concept image');
  res.type('image/jpeg').send(Buffer.from(card.image.slice('data:image/jpeg;base64,'.length),'base64'));
}));
studioRouter.post(base, route(async (req,res) => {
  const project = parse(uuid,param(req,'projectId'));
  const actor = auth(req);
  if (req.body?.image != null) throw forbidden(transferMessage);
  const input = parse(concept,req.body);
  const result = await db.transaction().execute(async trx => {
    await lockJourneyProject(trx,actor.workspaceId,project);
    if (input.lane === 'selected' && actor.role === 'member') throw forbidden('Ask a workspace owner or admin to select this concept.');
    if (input.designId) {
      const {rows} = await sql`
        SELECT 1 FROM design_documents d JOIN design_revisions r ON r.document_id=d.id
        WHERE d.id=${input.designId}::uuid AND d.workspace_id=${actor.workspaceId}::uuid
          AND d.project_id=${project}::uuid AND r.revision=${input.revision}
      `.execute(trx);
      if (!rows.length) throw notFound('Project design revision');
    }
    const {rows:[count]} = await sql<{ total:number }>`SELECT count(*) AS total FROM studio_concepts WHERE project_id=${project}::uuid`.execute(trx);
    if (count.total >= 120) throw badRequest('This board holds up to 120 concepts.');
    const {rows:[created]} = await sql`
      INSERT INTO studio_concepts(project_id,author_id,title,notes,color,lane,design_id,revision,image)
      VALUES (${project}::uuid,${actor.userId}::uuid,${input.title},${input.notes},${input.color},${input.lane},${input.designId}::uuid,${input.revision},${input.image}) RETURNING id
    `.execute(trx);
    return created;
  });
  res.status(201).json(result);
}));
studioRouter.patch(base + '/:id', route(async (req,res) => {
  const project = parse(uuid,param(req,'projectId'));
  const id = parse(uuid,param(req,'id'));
  const actor = auth(req);
  if (req.body?.image != null) throw forbidden(transferMessage);
  const body = parse(z.object({lane:concept.shape.lane, title:concept.shape.title, notes:concept.shape.notes, color:concept.shape.color,image:image.optional()}).strict(),req.body);
  await db.transaction().execute(async trx => {
    await lockJourneyProject(trx,actor.workspaceId,project);
    const {rows:[card]} = await sql<{author_id:string|null;lane:string}>`SELECT author_id,lane FROM studio_concepts WHERE id=${id}::uuid AND project_id=${project}::uuid FOR UPDATE`.execute(trx);
    if (!card) throw notFound('Concept');
    if (actor.role === 'member' && (card.author_id !== actor.userId || body.lane === 'selected' || card.lane === 'selected')) throw forbidden();
    await sql`UPDATE studio_concepts SET lane=${body.lane},title=${body.title},notes=${body.notes},color=${body.color},
      ${body.image === undefined ? sql`` : sql`image=${body.image},`} updated_at=now() WHERE id=${id}::uuid`.execute(trx);
  });
  res.status(204).end();
}));
