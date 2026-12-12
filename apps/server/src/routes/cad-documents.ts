import { Router } from 'express';
import { sql, type SqlBool } from 'kysely';
import { z } from 'zod';
import type { CadDetail, CadDocument, Sketch } from '@sv/cad-core';
import { auth, type AuthContext } from '../auth/session.js';
import { db, type Db } from '../db/index.js';
import { badRequest, conflict, forbidden, notFound, parse, route, shortText, uuid } from '../lib/http.js';
import { cadSourceSchema, solveCadSource } from '../services/cad-validation.js';
import { requireActivityOfProject } from '../services/journey-first.js';
import { assertCanDoJourneyWork, canEditJourneyDesign, invalidateJourneyReview, lockJourneyProject } from '../services/journey-progression.js';
import { param } from './util.js';

// Experimental and disabled by default. Never trusts IDs without workspace and role checks.
export const cadDocumentsRouter=Router();
type Row={id:string; workspace_id:string; owner_id:string|null; assignee_id:string|null; name:string; project_id:string|null; journey_activity_id:string|null; head_revision:number; created_at:Date;updated_at:Date;archived_at:Date|null};
const revision=z.number().int().positive().max(2147483646);
const createInput=z.object({name:shortText(120).min(1),plane:z.literal('XY'),projectId:uuid.optional(),journeyActivityId:uuid.optional()}).strict();
const saveInput=z.object({expectedRevision:revision,name:shortText(120).min(1),source:cadSourceSchema}).strict();
const archiveInput=z.object({expectedRevision:revision}).strict();
function document(row:Row,a:AuthContext):CadDocument {return {id:row.id,workspaceId:row.workspace_id,ownerId:row.owner_id,name:row.name,projectId:row.project_id,journeyActivityId:row.journey_activity_id,headRevision:row.head_revision,createdAt:row.created_at.toISOString(),updatedAt:row.updated_at.toISOString(),archivedAt:row.archived_at?.toISOString()??null,canEdit:canEditJourneyDesign(a,row)};}
function assertEdit(row:Row,a:AuthContext){if(!document(row,a).canEdit)throw forbidden('You do not have permission to edit this sketch for its current assignment');}
const sketchRows = sql`
  SELECT d.id,d.workspace_id,d.owner_id,d.name,d.project_id,d.journey_activity_id,d.head_revision,
    d.created_at,d.updated_at,d.archived_at,j.assignee_id
  FROM cad_documents d LEFT JOIN journey_activities j ON j.id=d.journey_activity_id AND j.project_id=d.project_id
`;
async function getRow(executor:Db,a:AuthContext,id:string,lock=false,archived=false):Promise<Row> {
 const r=await sql<Row>`${sketchRows} WHERE d.id=${id}::uuid AND d.workspace_id=${a.workspaceId}::uuid AND ${archived ? sql`archived_at IS NOT NULL` : sql`archived_at IS NULL`} ${lock ? sql`FOR UPDATE OF d` : sql``}`.execute(executor);
 if(!r.rows[0])throw notFound('Sketch');return r.rows[0];
}
async function lockSketch(executor: Db, actor: AuthContext, id: string, archived = false) {
  const context = await getRow(executor, actor, id, false, archived);
  if (context.project_id) await lockJourneyProject(executor, actor.workspaceId, context.project_id);
  const row = await getRow(executor, actor, id, true, archived);
  if (row.project_id !== context.project_id || row.journey_activity_id !== context.journey_activity_id) throw conflict('This sketch was linked to a project. Refresh before saving.');
  return row;
}
async function detail(executor:Db,a:AuthContext,row:Row):Promise<CadDetail>{
 const r=await sql<{source:unknown}>`SELECT source FROM cad_document_revisions WHERE document_id=${row.id}::uuid AND revision=${row.head_revision}`.execute(executor);
 if(!r.rows[0])throw new Error('Sketch head revision missing');
 const parsed=cadSourceSchema.safeParse(r.rows[0].source);if(!parsed.success||parsed.data.id!==row.id||parsed.data.revision!==row.head_revision)throw new Error('Persisted sketch is invalid');
 const source=parsed.data as Sketch;
 // Reconstruct and validate numerical state on every reopen; never silently rewrite the stored source.
 try{solveCadSource(source)}catch{throw new Error('Persisted sketch cannot be reconstructed safely');}
 return {document:document(row,a),source};
}
cadDocumentsRouter.get('/',route(async(req,res)=>{
 const a=auth(req);const {projectId}=parse(z.object({projectId:uuid.optional()}),req.query);
 if(projectId){const p=await sql<{exists:SqlBool}>`SELECT EXISTS(SELECT 1 FROM projects WHERE id=${projectId}::uuid AND workspace_id=${a.workspaceId}::uuid) AS exists`.execute(db);if(!p.rows[0].exists)throw notFound('Project');}
 const projectFilter=projectId?sql`AND d.project_id=${projectId}::uuid`:sql``;
 const r=await sql<Row>`${sketchRows} WHERE d.workspace_id=${a.workspaceId}::uuid AND d.archived_at IS NULL ${projectFilter} ORDER BY updated_at DESC LIMIT 200`.execute(db);
 res.set('Cache-Control','no-store').json(r.rows.map(x=>document(x,a)));
}));
cadDocumentsRouter.get('/archived',route(async(req,res)=>{
 const a=auth(req);const r=await sql<Row>`${sketchRows} WHERE d.workspace_id=${a.workspaceId}::uuid AND d.archived_at IS NOT NULL ORDER BY updated_at DESC LIMIT 200`.execute(db);
 res.set('Cache-Control','no-store').json(r.rows.map(x=>document(x,a)));
}));
cadDocumentsRouter.post('/',route(async(req,res)=>{
 const a=auth(req),b=parse(createInput,req.body);
 const out=await db.transaction().execute(async trx=>{
  let projectId=b.projectId??null;
  if(projectId){const p=await sql<{exists:SqlBool}>`SELECT EXISTS(SELECT 1 FROM projects WHERE id=${projectId}::uuid AND workspace_id=${a.workspaceId}::uuid) AS exists`.execute(trx);if(!p.rows[0].exists)throw badRequest('Project must belong to this workspace');}
  if(b.journeyActivityId){
   const r=await sql<{project_id:string}>`SELECT a.project_id FROM journey_activities a JOIN projects p ON p.id=a.project_id WHERE a.id=${b.journeyActivityId}::uuid AND p.workspace_id=${a.workspaceId}::uuid`.execute(trx);
   if(!r.rows[0])throw badRequest('Journey activity must belong to this workspace');
   if(projectId&&projectId!==r.rows[0].project_id)throw badRequest('Journey activity belongs to a different project');
   projectId=r.rows[0].project_id;
  }
  if (projectId) {
    await lockJourneyProject(trx, a.workspaceId, projectId);
    if (b.journeyActivityId) assertCanDoJourneyWork(a, await requireActivityOfProject(b.journeyActivityId, projectId, trx));
  }
  const r=await sql<{id:string}>`INSERT INTO cad_documents(workspace_id,owner_id,name,project_id,journey_activity_id) VALUES(${a.workspaceId}::uuid,${a.userId}::uuid,${b.name},${projectId}::uuid,${b.journeyActivityId}::uuid) RETURNING id`.execute(trx);const id=r.rows[0].id;
  const source:Sketch={schemaVersion:1,id,plane:'XY',units:'m',revision:1,entities:[],constraints:[]};
  await sql`INSERT INTO cad_document_revisions(document_id,revision,source,author_id) VALUES(${id}::uuid,1,${JSON.stringify(source)}::jsonb,${a.userId}::uuid)`.execute(trx);
  return detail(trx,a,await getRow(trx,a,id));
 });res.status(201).json(out);
}));
cadDocumentsRouter.get('/:id',route(async(req,res)=>{
 const a = auth(req);
 const { projectId } = parse(z.object({ projectId: uuid.optional() }), req.query);
 const row = await getRow(db, a, parse(uuid, param(req, 'id')));
 if (projectId && projectId !== row.project_id) throw notFound('Sketch');
 res.set('Cache-Control', 'no-store').json(await detail(db, a, row));
}));
cadDocumentsRouter.put('/:id',route(async(req,res)=>{
 const a=auth(req),id=parse(uuid,param(req,'id')),b=parse(saveInput,req.body);if(b.source.id!==id||b.source.revision!==b.expectedRevision)throw badRequest('Source ID and revision must match the document and expected revision');
 // Check read permission and editor role before running numerical work on untrusted input.
 assertEdit(await getRow(db,a,id),a);
 let solved:Sketch;try{solved=solveCadSource(b.source as Sketch)}catch(e){throw badRequest(e instanceof Error?e.message:'Sketch cannot be solved');}
 const out=await db.transaction().execute(async trx=>{
  const row=await lockSketch(trx,a,id);assertEdit(row,a);if(row.head_revision!==b.expectedRevision)throw conflict('Sketch changed in another session; keep your unsaved work and reload.');
  const current=await detail(trx,a,row);const existing=new Map(current.source.entities.map(e=>[e.id,e]));const now=new Date().toISOString();
  const source:Sketch={...solved,revision:row.head_revision+1,entities:solved.entities.map(e=>{const old=existing.get(e.id);if(old&&old.type!==e.type)throw badRequest('An entity ID cannot change type');return {...e,ownerId:old?.ownerId??a.userId,createdAt:old?.createdAt??now};})};
  await sql`INSERT INTO cad_document_revisions(document_id,revision,source,author_id) VALUES(${id}::uuid,${source.revision},${JSON.stringify(source)}::jsonb,${a.userId}::uuid)`.execute(trx);
  await sql`UPDATE cad_documents SET name=${b.name},head_revision=${source.revision},updated_at=now() WHERE id=${id}::uuid`.execute(trx);
  if (row.project_id && row.journey_activity_id) await invalidateJourneyReview(trx, row.journey_activity_id, row.project_id, a.userId);
  return detail(trx,a,await getRow(trx,a,id));
 });res.json(out);
}));
cadDocumentsRouter.post('/:id/archive',route(async(req,res)=>{
 const a=auth(req),id=parse(uuid,param(req,'id')),b=parse(archiveInput,req.body);
 await db.transaction().execute(async trx => {
  const row = await lockSketch(trx, a, id);
  assertEdit(row, a);
  if (row.head_revision !== b.expectedRevision) throw conflict('Sketch changed in another session; reload before archiving.');
  await sql`UPDATE cad_documents SET archived_at=now(),updated_at=now() WHERE id=${id}::uuid`.execute(trx);
  if (row.project_id && row.journey_activity_id) await invalidateJourneyReview(trx, row.journey_activity_id, row.project_id, a.userId);
 });res.status(204).end();
}));

cadDocumentsRouter.post('/:id/unarchive',route(async(req,res)=>{
 const a=auth(req),id=parse(uuid,param(req,'id')),b=parse(archiveInput,req.body);
 const out=await db.transaction().execute(async trx=>{
  const row=await lockSketch(trx,a,id,true);assertEdit(row,a);if(row.head_revision!==b.expectedRevision)throw conflict('Sketch revision changed; reload before restoring.');
  await sql`UPDATE cad_documents SET archived_at=NULL,updated_at=now() WHERE id=${id}::uuid`.execute(trx);return detail(trx,a,await getRow(trx,a,id));
 });res.json(out);
}));
