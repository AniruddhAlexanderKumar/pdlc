import { rejectEmbeddedImage, safeDownloadName } from './file-policy.js';
import { ORIGINAL_FILE_WARNING, ORIGINAL_FILE_SHARE_ACK } from '@sv/shared';
import {raw} from 'express';
import {rateLimit} from 'express-rate-limit';
import {randomUUID} from 'node:crypto';
import {frameSchema,metadataSchema,identify} from '../services/studio-artifacts.js';
import { Router } from 'express';
import { sql, type SqlBool } from 'kysely';
import { z } from 'zod';
import type { DesignDetail, DesignDocument, DesignKind, DiagramSource, ModelSource } from '@sv/shared';
import { auth, type AuthContext } from '../auth/session.js';
import { db, type Db } from '../db/index.js';
import { badRequest, conflict, forbidden, notFound, parse, route, shortText, uuid, HttpError } from '../lib/http.js';
import { makeModelStl } from '@sv/cad-core';
import { diagramSourceSchema, modelSourceSchema } from '../services/design-validation.js';
import { requireActivityOfProject } from '../services/journey-first.js';
import { assertCanDoJourneyWork, canEditJourneyDesign, invalidateJourneyReview, lockJourneyProject } from '../services/journey-progression.js';
import { param } from './util.js';

import { checkStorage } from './design-storage.js';

export const designsRouter = Router();
designsRouter.route('/preferences/:projectId')
  .get(route(async(req,res)=>{
    const a=auth(req), project=parse(uuid,param(req,'projectId'));
    const {rows:[setting]}=await sql<{level:string|null}>`SELECT s.level FROM projects p
      LEFT JOIN studio_preferences s ON s.project_id=p.id AND s.user_id=${a.userId}
      WHERE p.id=${project} AND p.workspace_id=${a.workspaceId}`.execute(db);
    if(!setting)throw notFound('Project');
    res.set('Cache-Control','no-store').json(setting);
  }))
  .put(route(async(req,res)=>{
    const a=auth(req), project=parse(uuid,param(req,'projectId'));
    const {level}=parse(z.object({level:z.enum(['beginner','intermediate','advanced'])}).strict(),req.body);
    const result=await sql`INSERT INTO studio_preferences(project_id,user_id,level)
      SELECT id,${a.userId},${level} FROM projects WHERE id=${project} AND workspace_id=${a.workspaceId}
      ON CONFLICT(project_id,user_id) DO UPDATE SET level=excluded.level RETURNING level`.execute(db);
    if(!result.rows.length)throw notFound('Project');
    res.json({level});
  }));
type Row = { id:string; title:string; kind:DesignKind; owner_id:string|null; owner_name:string|null; assignee_id:string|null; project_id:string|null; product_id:string|null; journey_activity_id:string|null; head_revision:number; created_at:Date; updated_at:Date };
function toDocument(row:Row, a:AuthContext):DesignDocument {
  return { id:row.id, title:row.title, kind:row.kind, ownerId:row.owner_id, ownerName:row.owner_name, projectId:row.project_id, productId:row.product_id, journeyActivityId:row.journey_activity_id, headRevision:row.head_revision, createdAt:row.created_at.toISOString(), updatedAt:row.updated_at.toISOString(), canEdit:canEditJourneyDesign(a,row) };
}
async function getDocument(executor:Db, a:AuthContext, id:string, lock=false) {
  const result=await sql<Row>`SELECT d.id,d.title,d.kind,d.owner_id,u.name AS owner_name,j.assignee_id,d.project_id,d.product_id,d.journey_activity_id,d.head_revision,d.created_at,d.updated_at
    FROM design_documents d LEFT JOIN users u ON u.id=d.owner_id
    LEFT JOIN journey_activities j ON j.id=d.journey_activity_id AND j.project_id=d.project_id WHERE d.id=${id}::uuid AND d.workspace_id=${a.workspaceId}::uuid ${lock ? sql`FOR UPDATE OF d` : sql``}`.execute(executor);
  if (!result.rows[0]) throw notFound('Design');
  return result.rows[0];
}
async function lockDocument(executor: Db, actor: AuthContext, id: string) {
  const context = await getDocument(executor, actor, id);
  if (context.project_id) await lockJourneyProject(executor, actor.workspaceId, context.project_id);
  const row = await getDocument(executor, actor, id, true);
  if (row.project_id !== context.project_id || row.journey_activity_id !== context.journey_activity_id) throw conflict('This design was linked to a project. Refresh before saving.');
  return row;
}
async function detail(executor:Db, a:AuthContext, row:Row):Promise<DesignDetail<DiagramSource | ModelSource>> {
  const revision=await sql<{source:DiagramSource | ModelSource; bytes:number|null; name:string|null; sha:string|null; ack_at:Date|null; author_id:string|null}>`
    SELECT r.source, octet_length(r.original_file) AS bytes, r.source#>>'{external,file,name}' AS name,
      r.source#>>'{external,file,sha256}' AS sha, r.file_share_ack_at AS ack_at, r.author_id
    FROM design_revisions r WHERE r.document_id=${row.id}::uuid AND r.revision=${row.head_revision}`.execute(executor);
  if (!revision.rows[0]) throw new Error('Design head revision missing');
  rejectEmbeddedImage(revision.rows[0].source);
  const head = revision.rows[0];
  const file = head.bytes !== null && head.author_id ? {
    revision: row.head_revision,
    name: safeDownloadName(head.name ?? 'original'),
    bytes: head.bytes,
    sha256: head.sha ?? '',
    scanStatus: 'unscanned' as const,
    warning: ORIGINAL_FILE_WARNING,
    sharedAcked: head.ack_at !== null,
    uploadedBySelf: head.author_id === a.userId
  } : undefined;
  return {document:toDocument(row,a),source:head.source,...(file?{file}:{})};
}
function assertEdit(row:Row,a:AuthContext) { if (!toDocument(row,a).canEdit) throw forbidden('You do not have permission to edit this design for its current assignment'); }
const createInput=z.object({title:shortText(120).min(1),format:z.enum(['external','wireframe']).optional(),kind:z.enum(['diagram','model']).default('diagram'),projectId:uuid.nullable(),productId:uuid.nullable(),journeyActivityId:uuid.nullable().optional()}).strict();
const saveInput=z.object({expectedRevision:z.number().int().positive(),summary:shortText(200).default(''),source:z.unknown()}).strict();
const readSource = (kind: DesignKind, source: unknown) => kind === 'model' ? parse(modelSourceSchema, source) : parse(diagramSourceSchema, source);

designsRouter.get('/', route(async(req,res)=>{
 const a=auth(req), { projectId, productId, kind }=parse(z.object({
  projectId:uuid.optional(), productId:uuid.optional(), kind:z.enum(['diagram','model']).optional()
 }),req.query);
 if(projectId){
  const project=await db.selectFrom('projects').select('id').where('id','=',projectId).where('workspace_id','=',a.workspaceId).executeTakeFirst();
  if(!project) throw notFound('Project');
 }
 const projectFilter=projectId ? sql`AND d.project_id=${projectId}::uuid` : sql``;
 const productFilter=productId ? sql`AND d.product_id=${productId}::uuid` : sql``;
 const kindFilter=kind ? sql`AND d.kind=${kind}` : sql``;
 const rows=await sql<Row>`SELECT d.id,d.title,d.kind,d.owner_id,u.name AS owner_name,j.assignee_id,d.project_id,d.product_id,d.journey_activity_id,d.head_revision,d.created_at,d.updated_at
 FROM design_documents d LEFT JOIN users u ON u.id=d.owner_id
    LEFT JOIN journey_activities j ON j.id=d.journey_activity_id AND j.project_id=d.project_id
 WHERE d.workspace_id=${a.workspaceId}::uuid ${projectFilter} ${productFilter} ${kindFilter}
 ORDER BY d.updated_at DESC LIMIT 200`.execute(db);
 res.set('Cache-Control','no-store').json(rows.rows.map(r=>toDocument(r,a)));
}));
designsRouter.post('/',route(async(req,res)=>{
 const a=auth(req), b=parse(createInput,req.body);
 if (b.format && (!b.projectId || b.kind!=='diagram')) throw badRequest('Choose a project for this artifact.');
 const result=await db.transaction().execute(async trx=>{
  if(b.format && b.productId) {
    const product=await trx.selectFrom('products').select('project_id').where('id','=',b.productId).where('workspace_id','=',a.workspaceId).executeTakeFirst();
    if(!product || product.project_id!==b.projectId)throw badRequest('The product belongs to a different project.');
  }
  if(b.projectId){const r=await sql<{exists:SqlBool}>`SELECT EXISTS(SELECT 1 FROM projects WHERE id=${b.projectId}::uuid AND workspace_id=${a.workspaceId}::uuid) AS exists`.execute(trx);if(!r.rows[0].exists)throw badRequest('Project must belong to this workspace');}
  if(b.productId){const r=await sql<{exists:SqlBool}>`SELECT EXISTS(SELECT 1 FROM products WHERE id=${b.productId}::uuid AND workspace_id=${a.workspaceId}::uuid) AS exists`.execute(trx);if(!r.rows[0].exists)throw badRequest('Product must belong to this workspace');}
  // A journey-linked design must belong to a journey in this workspace; the link also pins the project.
  let projectId=b.projectId;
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
  const inserted=await sql<{id:string}>`INSERT INTO design_documents(workspace_id,owner_id,project_id,product_id,journey_activity_id,title,kind) VALUES(${a.workspaceId}::uuid,${a.userId}::uuid,${projectId}::uuid,${b.productId}::uuid,${b.journeyActivityId}::uuid,${b.title},${b.kind}) RETURNING id`.execute(trx);
  const id=inserted.rows[0].id;
  const initial = b.kind === 'model'
    ? { schemaVersion: 1, profile: 'rectangle', width: 40, depth: 25, height: 12 }
    : { schemaVersion: 1, nodes: [], edges: [],
      ...(b.format==='external'?{external:{tool:'',version:'',url:'',subsystem:'',description:'',issues:''}}:
        b.format==='wireframe'?{screens:[{id:randomUUID(),name:'Home',size:'mobile',elements:[]}]}:{}) };
  await sql`INSERT INTO design_revisions(document_id,revision,source,author_id,summary) VALUES(${id}::uuid,1,${JSON.stringify(initial)}::jsonb,${a.userId}::uuid,'Created')`.execute(trx);
  return detail(trx,a,await getDocument(trx,a,id));
 });res.status(201).json(result);
}));
designsRouter.get('/:id', route(async (req, res) => {
  const actor = auth(req);
  const { projectId } = parse(z.object({ projectId: uuid.optional() }), req.query);
  const row = await getDocument(db, actor, parse(uuid, param(req, 'id')));
  if (projectId && projectId !== row.project_id) throw notFound('Design');
  res.set('Cache-Control', 'no-store').json(await detail(db, actor, row));
}));
designsRouter.get('/:id/revisions',route(async(req,res)=>{
 const a=auth(req),id=parse(uuid,param(req,'id'));await getDocument(db,a,id);
 const r=await sql<{revision:number;summary:string;author_name:string|null;created_at:Date}>`SELECT r.revision,r.summary,u.name AS author_name,r.created_at FROM design_revisions r LEFT JOIN users u ON u.id=r.author_id WHERE r.document_id=${id}::uuid ORDER BY r.revision DESC LIMIT 200`.execute(db);
 res.set('Cache-Control','no-store').json(r.rows.map(x=>({revision:x.revision,summary:x.summary,authorName:x.author_name,createdAt:x.created_at.toISOString()})));
}));
designsRouter.put('/:id',route(async(req,res)=>{
 const a=auth(req),id=parse(uuid,param(req,'id')),b=parse(saveInput,req.body);
 const out=await db.transaction().execute(async trx=>{
  const row=await lockDocument(trx,a,id);assertEdit(row,a);if(row.head_revision!==b.expectedRevision)throw conflict('This design changed in another session. Your unsaved changes are still in this tab; copy them before reloading.');
  const current=(await detail(trx,a,row)).source;
  if ('external' in current) throw badRequest('Use Add new revision for an external design.');
  rejectEmbeddedImage(b.source);
  const checked='screens' in current ? parse(frameSchema,b.source) : readSource(row.kind,b.source);
  const next=row.head_revision+1;
  await sql`INSERT INTO design_revisions(document_id,revision,source,author_id,summary) VALUES(${id}::uuid,${next},${JSON.stringify(checked)}::jsonb,${a.userId}::uuid,${b.summary})`.execute(trx);
  await sql`UPDATE design_documents SET head_revision=${next},updated_at=now() WHERE id=${id}::uuid`.execute(trx);
  if (row.project_id && row.journey_activity_id) await invalidateJourneyReview(trx, row.journey_activity_id, row.project_id, a.userId);
  return detail(trx,a,await getDocument(trx,a,id));
 });res.json(out);
}));
designsRouter.post('/:id/revisions/:revision/restore',route(async(req,res)=>{
 const a=auth(req),id=parse(uuid,param(req,'id')), revision=parse(z.coerce.number().int().positive(),param(req,'revision'));
 const b=parse(z.object({expectedRevision:z.number().int().positive()}).strict(),req.body);
 const out=await db.transaction().execute(async trx=>{
  const row=await lockDocument(trx,a,id);assertEdit(row,a);if(row.head_revision!==b.expectedRevision)throw conflict('This design changed in another session. Reload before restoring.');
  const old=await sql<{source:unknown; bytes:number|null}>`SELECT source,octet_length(original_file) bytes FROM design_revisions WHERE document_id=${id}::uuid AND revision=${revision}`.execute(trx);if(!old.rows[0])throw notFound('Revision');
  rejectEmbeddedImage(old.rows[0].source);
  // Revalidate older snapshots without converting or updating the immutable source.
  await checkStorage(trx,a,row.project_id,old.rows[0].bytes ?? 0);
  const historical=old.rows[0].source as DiagramSource;
  if(historical.screens)parse(frameSchema,historical);
  else if(!historical.external)readSource(row.kind,historical);
  const next=row.head_revision+1;
  await sql`INSERT INTO design_revisions(document_id,revision,source,original_file,author_id,summary)
    SELECT document_id,${next},source,original_file,${a.userId}::uuid,${`Restored revision ${revision}`}
    FROM design_revisions WHERE document_id=${id}::uuid AND revision=${revision}`.execute(trx);
  await sql`UPDATE design_documents SET head_revision=${next},updated_at=now() WHERE id=${id}::uuid`.execute(trx);
  if (row.project_id && row.journey_activity_id) await invalidateJourneyReview(trx, row.journey_activity_id, row.project_id, a.userId);
  return detail(trx,a,await getDocument(trx,a,id));
 });res.json(out);
}));

designsRouter.get('/:id/revisions/:revision/stl', route(async (req, res) => {
  const actor = auth(req);
  const id = parse(uuid, param(req, 'id'));
  const revision = parse(z.coerce.number().int().positive(), param(req, 'revision'));
  const document = await getDocument(db, actor, id);
  if (document.kind !== 'model') throw notFound('Model');
  const saved = await sql<{source: unknown}>`SELECT source FROM design_revisions
    WHERE document_id=${id}::uuid AND revision=${revision}`.execute(db);
  if (!saved.rows[0]) throw notFound('Version');
  const mesh = makeModelStl(parse(modelSourceSchema, saved.rows[0].source));
  res.set('Cache-Control', 'no-store').attachment(`${document.title}-v${revision}.stl`)
    .type('application/octet-stream').send(Buffer.from(mesh));
}));

async function checkedRevision(actor: AuthContext, id: string, revision: number) {
  await getDocument(db, actor, id);
  const {rows:[version]} = await sql<{source: DiagramSource | ModelSource}>`
    SELECT source FROM design_revisions WHERE document_id=${id}::uuid AND revision=${revision}
  `.execute(db);
  if (!version) throw notFound('Design revision');
  rejectEmbeddedImage(version.source);
  return version;
}
const versionNumber = z.coerce.number().int().min(1).max(2147483647);
designsRouter.get('/:id/revisions/:revision', route(async(req,res) => {
  const version = await checkedRevision(auth(req),parse(uuid,param(req,'id')),parse(versionNumber,param(req,'revision')));
  res.set('Cache-Control','no-store').json(version);
}));
designsRouter.get('/:id/revisions/:revision/notes', route(async(req,res) => {
  const id = parse(uuid,param(req,'id'));
  const revision = parse(versionNumber,param(req,'revision'));
  await checkedRevision(auth(req),id,revision);
  const {rows} = await sql`
    SELECT n.id,n.body,n.x,n.y,n.created_at AS "createdAt",u.name AS author
    FROM studio_revision_notes n LEFT JOIN users u ON u.id=n.author_id
    WHERE n.design_id=${id}::uuid AND n.revision=${revision} ORDER BY n.created_at DESC,n.id LIMIT 100
  `.execute(db);
  res.set('Cache-Control','no-store').json(rows);
}));
designsRouter.post('/:id/revisions/:revision/notes', route(async(req,res) => {
  const actor = auth(req);
  const id = parse(uuid,param(req,'id'));
  const revision = parse(versionNumber,param(req,'revision'));
  const data = parse(z.object({
    body:shortText(1200).min(1),
    pin:z.object({x:z.number().min(0).max(1),y:z.number().min(0).max(1)}).strict().optional()
  }).strict(),req.body);
  const version = await checkedRevision(actor,id,revision);
  if (data.pin && !('nodes' in version.source)) throw badRequest('Canvas pins are available on diagrams.');
  const {rows:[note]} = await sql`
    INSERT INTO studio_revision_notes(design_id,revision,author_id,body,x,y)
    VALUES (${id}::uuid,${revision},${actor.userId}::uuid,${data.body},${data.pin?.x ?? null},${data.pin?.y ?? null}) RETURNING id
  `.execute(db);
  res.status(201).json(note);
}));

// Raw bytes are never copied into Journey snapshots, provider prompts or JSON responses.
designsRouter.post('/:id/external',rateLimit({windowMs:60000,limit:20,message:{error:'Upload limit reached. Try again in a minute.'},keyGenerator:req=>auth(req).userId}),
  raw({type:'application/octet-stream',limit:'10mb',inflate:false}),route(async(req,res)=>{
    const actor=auth(req), id=parse(uuid,param(req,'id'));
    let input:unknown;
    try {input=JSON.parse(decodeURIComponent(req.get('X-Design-Metadata')??''));}
    catch {throw badRequest('Invalid revision metadata');}
    const {expectedRevision,summary,name,...meta}=parse(metadataSchema,input);
    if (!req.is('application/octet-stream') && name) throw badRequest('Upload the original file.');
    const bytes=Buffer.isBuffer(req.body)?req.body:Buffer.alloc(0);
    if (!name && (bytes.length || !meta.url)) throw badRequest('Supply a file or an HTTPS reference.');
    const file=name?identify(name,bytes):undefined;
    const result=await db.transaction().execute(async trx=>{
      const row=await lockDocument(trx,actor,id);
      assertEdit(row,actor);
      if(row.head_revision!==expectedRevision) throw conflict('Revision changed. Keep this draft and review the latest version.');
      const current=(await detail(trx,actor,row)).source;
      if(!row.project_id || !('external' in current)) throw badRequest('Choose an external design.');
      if(file){
        await checkStorage(trx,actor,row.project_id,bytes.length);
        const duplicate=await sql`SELECT revision FROM design_revisions WHERE document_id=${id} AND source#>>'{external,file,sha256}'=${file.sha256} LIMIT 1`.execute(trx);
        if(duplicate.rows.length) throw conflict('Duplicate file. Review or restore the saved revision.');
      }
      if(!file && current.external && !current.external.file && current.external.url===meta.url &&
          current.external.version===meta.version && current.external.description===meta.description &&
          current.external.issues===meta.issues && current.external.tool===meta.tool && current.external.subsystem===meta.subsystem)
        throw conflict('This reference and version are already saved.');
      const next=expectedRevision+1;
      const source={...current,external:{...meta,file}};
      await sql`INSERT INTO design_revisions(document_id,revision,source,original_file,author_id,summary)
        VALUES(${id},${next},${JSON.stringify(source)}::jsonb,${file?bytes:null},${actor.userId},${summary})`.execute(trx);
      await sql`UPDATE design_documents SET head_revision=${next},updated_at=now() WHERE id=${id}`.execute(trx);
      if(row.journey_activity_id) await invalidateJourneyReview(trx,row.journey_activity_id,row.project_id,actor.userId);
      return detail(trx,actor,await getDocument(trx,actor,id));
    });
    res.status(201).json(result);
  }));

// Sharing an unscanned original with other project members requires an explicit
// acknowledgement from the uploader's side before the bytes become downloadable.
designsRouter.post('/:id/revisions/:revision/file-share-ack',route(async(req,res)=>{
  const a=auth(req),id=parse(uuid,param(req,'id')),revision=parse(versionNumber,param(req,'revision'));
  const row=await getDocument(db,a,id);assertEdit(row,a);
  parse(z.object({acknowledgement:z.literal(ORIGINAL_FILE_SHARE_ACK)}).strict(),req.body);
  // Only the uploader (the revision author) can acknowledge sharing.
  const updated=await sql`UPDATE design_revisions SET file_share_ack_at=now(),file_share_ack_by=${a.userId}::uuid
    WHERE document_id=${id}::uuid AND revision=${revision} AND original_file IS NOT NULL
      AND file_share_ack_at IS NULL AND author_id=${a.userId}::uuid`.execute(db) as {numUpdatedRows?: bigint};
  if(!Number(updated.numUpdatedRows ?? 0)) {
    const {rows:[existing]}=await sql<{acked:boolean;isAuthor:boolean}>`SELECT file_share_ack_at IS NOT NULL AS acked,
      author_id=${a.userId}::uuid AS is_author
      FROM design_revisions WHERE document_id=${id}::uuid AND revision=${revision} AND original_file IS NOT NULL`.execute(db);
    if(!existing) throw notFound('Original');
    if(!existing.acked && !existing.isAuthor) throw forbidden('Only the original uploader can share this file with project members.');
  }
  res.json({acknowledged:true});
}));

designsRouter.get('/:id/revisions/:revision/original',rateLimit({windowMs:60000,limit:60,keyGenerator:req=>auth(req).userId,
  message:{error:'Download limit reached. Try again in a minute.'}}),route(async(req,res)=>{
  const a=auth(req),id=parse(uuid,param(req,'id')),revision=parse(versionNumber,param(req,'revision'));
  await getDocument(db,a,id);
  const {rows:[file]}=await sql<{name:string;bytes:Buffer;author_id:string|null;acked:boolean}>`
    SELECT r.original_file AS bytes, r.source#>>'{external,file,name}' AS name, r.author_id,
      r.file_share_ack_at IS NOT NULL AS acked
    FROM design_revisions r WHERE r.document_id=${id}::uuid AND r.revision=${revision} AND r.original_file IS NOT NULL`.execute(db);
  if(!file)throw notFound('Original');
  if(file.author_id!==a.userId && !file.acked)
    throw new HttpError(403,'The uploader has not confirmed sharing this unscanned file with project members yet.','share_confirmation_required');
  res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'none'; sandbox",'X-File-Scan-Status':'unscanned',
      'X-File-Warning':ORIGINAL_FILE_WARNING})
    .attachment(safeDownloadName(file.name)).type('application/octet-stream').send(file.bytes);
}));

const reviewPath='/:id/revisions/:revision/events';
designsRouter.get(reviewPath,route(async(req,res)=>{
  const id=parse(uuid,param(req,'id')),revision=parse(versionNumber,param(req,'revision'));
  await checkedRevision(auth(req),id,revision);
  const result=await sql`SELECT action,reason,created_at AS "createdAt",actor_id AS actor
    FROM design_review_events WHERE document_id=${id} AND revision=${revision} ORDER BY id DESC LIMIT 100`.execute(db);
  res.set('Cache-Control','no-store').json(result.rows);
}));
designsRouter.post(reviewPath,route(async(req,res)=>{
  const id=parse(uuid,param(req,'id')),revision=parse(versionNumber,param(req,'revision')),actor=auth(req);
  const {action,reason}=parse(z.object({action:z.enum(['submit','approve','changes','resolve']),reason:shortText(500).min(3)}).strict(),req.body);
  await db.transaction().execute(async trx=>{
    const row=await lockDocument(trx,actor,id);
    if(row.head_revision!==revision) throw conflict('Review the latest revision.');
    const {rows:[last]}=await sql<{action:string;actor_id:string}>`SELECT action,actor_id FROM design_review_events
      WHERE document_id=${id} AND revision=${revision} ORDER BY id DESC LIMIT 1`.execute(trx);
    if(action==='submit'){
      const {source}=await detail(trx,actor,row);
      if('external' in source && !source.external?.tool)throw badRequest('Record a revision before submitting.');
    }
    if(action==='submit'||action==='resolve'){
      assertEdit(row,actor);
      if(action==='resolve'?last?.action!=='changes':!!last && last.action!=='resolve') throw conflict('Review state changed.');
    }else{
      const {rows:[author]}=await sql<{author_id:string}>`SELECT author_id FROM design_revisions WHERE document_id=${id} AND revision=${revision}`.execute(trx);
      if(actor.role==='member'||actor.userId===author.author_id||actor.userId===last?.actor_id)throw forbidden('An independent workspace administrator must review.');
      if(last?.action!=='submit')throw conflict('No pending review.');
    }
    await sql`INSERT INTO design_review_events(document_id,revision,actor_id,action,reason)
      VALUES(${id},${revision},${actor.userId},${action},${reason})`.execute(trx);
  });
  res.status(201).json({action});
}));

// Parse before displaying a user-selected native file. Saving still uses the usual CAS endpoint.
designsRouter.post('/:id/check-import',route(async(req,res)=>{
  const actor=auth(req);
  const row=await getDocument(db,actor,parse(uuid,param(req,'id')));
  assertEdit(row,actor);
  const current=(await detail(db,actor,row)).source;
  if('external' in current)throw badRequest('Use Add new revision for external files.');
  const {source}=parse(z.object({source:z.unknown()}),req.body);
  rejectEmbeddedImage(source);
  const checked='screens' in current?parse(frameSchema,source):readSource(row.kind,source);
  res.set('Cache-Control','no-store').json({source:checked});
}));
