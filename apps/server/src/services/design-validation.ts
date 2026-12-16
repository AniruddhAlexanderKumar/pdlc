import { z } from 'zod';
import { DIAGRAM_SHAPES } from '@sv/shared';
import { shortText, uuid } from '../lib/http.js';

const node = z.object({ id: uuid, label: shortText(120).min(1), x: z.number().finite().min(0).max(1760), y: z.number().finite().min(0).max(1120), shape: z.enum(DIAGRAM_SHAPES).optional(), color: z.string().regex(/^#[0-9a-f]{6}$/i).optional() }).strict();
const edge = z.object({ id: uuid, from: uuid, to: uuid, label: shortText(80) }).strict();
export const diagramSourceSchema = z.object({ schemaVersion: z.literal(1), entries:z.array(z.object({id:uuid,type:shortText(30).min(1),fields:z.array(z.object({
  label:shortText(60).min(1),value:shortText(120)
}).strict()).length(5)}).strict()).max(40).optional(), nodes: z.array(node).max(100), edges: z.array(edge).max(200) }).strict().superRefine((source, ctx) => {
  const ids = new Set<string>();
  for (const n of source.nodes) { if (ids.has(n.id)) ctx.addIssue({ code:'custom', message:'Duplicate node ID' }); ids.add(n.id); }
  const edges = new Set<string>();
  for (const e of source.edges) {
    if (edges.has(e.id)) ctx.addIssue({ code:'custom', message:'Duplicate connector ID' }); edges.add(e.id);
    if (!ids.has(e.from) || !ids.has(e.to) || e.from === e.to) ctx.addIssue({ code:'custom', message:'Each connector must join two existing, distinct nodes' });
  }
});

const dimension = z.number().min(0.1).max(2000);
const position=z.number().min(-10000).max(10000);
export const modelPartSchema=z.object({
  id:uuid,name:shortText(60).min(1),group:shortText(60).optional(),tolerance:shortText(80).optional(),material:shortText(100).optional(),note:shortText(240).optional(),
  x:position,y:position,z:position,rotation:z.number().min(-360).max(360),
  profile: z.enum(['rectangle', 'circle', 'triangle']),
  width: dimension,
  depth: dimension,
  height: dimension
}).strict();
export const modelSourceSchema=modelPartSchema.partial({id:true,name:true,x:true,y:true,z:true,rotation:true}).extend({
  schemaVersion:z.literal(1), unit:z.enum(['mm','cm','m','in']).optional(),
  parts:z.array(modelPartSchema).max(31).optional()
}).strict().refine(s=>{
  const ids=[s.id,...(s.parts??[]).map(p=>p.id)];
  return new Set(ids).size===ids.length;
},'Duplicate part identifier');
