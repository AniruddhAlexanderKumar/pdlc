import {createHash} from 'node:crypto';
import {isIP} from 'node:net';
import {z} from 'zod';
import {frameControls} from '@sv/shared';
import {badRequest,shortText,uuid} from '../lib/http.js';

const color=z.string().regex(/^#[a-f0-9]{6}$/i).optional();
const control = z.object({
  fill:color,ink:color,bold:z.boolean().optional(),fontSize:z.int().min(8).max(96).optional(),radius:z.int().min(0).max(128).optional(),
  id:uuid,type:z.enum(frameControls),label:shortText(120).min(1),target:uuid.optional(),
  x:z.int().min(0),y:z.int().min(0),width:z.int().min(16),height:z.int().min(16),
  image:z.string().max(60000).regex(/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/)
    .refine(v=>{
      const b=Buffer.from(v.split(',')[1]??'','base64');
      return b.length>32 && b.readUInt32BE(16)<=1024 && b.readUInt32BE(20)<=1024;
    }).optional()
}).strict();
export const frameSchema = z.object({
  schemaVersion:z.literal(1),nodes:z.array(z.never()).max(0),edges:z.array(z.never()).max(0),
  screens:z.array(z.object({id:uuid,name:shortText(60).min(1),size:z.enum(['desktop','mobile']),
    width:z.int().min(160).max(4096).optional(),height:z.int().min(160).max(4096).optional(),elements:z.array(control).max(80)}).strict()).min(1).max(20)
}).strict().refine(({screens})=>{
  const ids = new Set(screens.map(s=>s.id));
  return ids.size===screens.length && screens.every(s=>{
    const width=s.width??(s.size==='mobile'?390:1280),height=s.height??(s.size==='mobile'?844:800);
    return new Set(s.elements.map(e=>e.id)).size===s.elements.length && s.elements.every(e=>
      e.x+e.width<=width && e.y+e.height<=height && (!e.target || ids.has(e.target)) && (!e.image || e.type==='Image'));
  });
},'Check screen links, identifiers and frame boundaries.');

function publicLink(value:string) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol==='https:' && !url.username && !url.password && !url.port &&
      !isIP(url.hostname) && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) &&
      !/(^|\.)(localhost|local|internal|lan|home)$/i.test(url.hostname) &&
      ![...url.searchParams.keys()].some(k=>/(token|secret|signature|password|api.?key|auth|credential)/i.test(k)) &&
      !/[\s\\]/.test(value) && !/[?&](token|key|password|signature|access_token)=/i.test(value);
  } catch {return false;}
}
export const metadataSchema=z.object({
  tool:shortText(80).min(1),version:shortText(80).min(1),subsystem:shortText(100),
  description:shortText(600).min(15),issues:shortText(400),url:z.string().max(1200).refine(publicLink,'Use a public HTTPS URL without credentials.'),
  expectedRevision:z.int().positive(),summary:shortText(200).min(3),name:z.string().max(120)
}).strict();

export function identify(name:string,bytes:Buffer) {
  if (name.length>120 || !/^[a-z0-9][a-z0-9 _()-]*\.[a-z0-9]+$/i.test(name) || bytes.length<8 || bytes.length>10485760)
    throw badRequest('Use a simple filename and a file between 8 bytes and 10 MiB.');
  const ext=name.split('.').pop()!.toLowerCase();
  const head=bytes.subarray(0,8192).toString('latin1');
  let decoded:string|undefined;
  const text=()=> {
    if(decoded!==undefined)return decoded;
    try { return decoded=new TextDecoder('utf-8',{fatal:true}).decode(bytes); } catch { return ''; }
  };
  const container=()=>{
    try {const data=JSON.parse(text());return data!==null && typeof data==='object';}catch{return false;}
  };
  const checks:Record<string,()=>boolean>={
    png:()=>bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a' && bytes.length>=45 && bytes.readUInt32BE(16)>0 && bytes.readUInt32BE(20)>0 && bytes.includes('IDAT') && head.slice(12,16)==='IHDR' && bytes.subarray(-8,-4).toString()==='IEND',
    jpg:()=>bytes.length>32 && bytes.readUInt16BE(0)===65496 && bytes[2]===255 && bytes.includes(Buffer.from([255,218])) && bytes.readUInt16BE(bytes.length-2)===65497,
    pdf:()=>/^%PDF-\d\.\d/.test(head) && bytes.includes('/Type') && bytes.includes('endobj') &&
      !/\/(JavaScript|JS|OpenAction|Launch|EmbeddedFile|RichMedia)\b/i.test(bytes.toString('latin1')) && bytes.subarray(-1024).includes('%%EOF'),
    step:()=>/^\s*ISO-10303-21;/i.test(head) && bytes.includes('HEADER;') && bytes.includes('DATA;') && /END-ISO-10303-21;/i.test(bytes.subarray(-256).toString()),
    iges:()=>/^.{72}S\s*1\s*$/m.test(head) && /^.{72}T\s*1\s*$/m.test(bytes.subarray(-256).toString()),
    dxf:()=>/^\s*0\s+SECTION\b/.test(head) && /EOF\s*$/.test(bytes.subarray(-128).toString()),
    glb:()=>bytes.length>=20 && head.startsWith('glTF') && bytes.readUInt32LE(4)===2 && bytes.readUInt32LE(8)===bytes.length &&
        bytes.readUInt32LE(12)<=bytes.length-20 && head.slice(16,20)==='JSON',
    stl:()=>bytes.length>84 && bytes.readUInt32LE(80)*50+84===bytes.length ||
      /^\s*solid\b/.test(head) && /facet normal/.test(head) && bytes.includes('endfacet') && bytes.includes('vertex') && /endsolid/.test(bytes.subarray(-256).toString()),
    obj:()=>/^v\s+[-+.\d]/m.test(text()) && /^f\s+\d/m.test(text()),
    csv:()=>head.includes('\n') && /[,;]/.test(head.split('\n',1)[0]) && !bytes.includes(0) && !/(^|[,;\n])\s*"?[=+@-]/m.test(text()) && !!text(),
    json:()=>bytes.length<=1048576 && container(),
    gltf:()=>checks.json() && JSON.parse(text())?.asset?.version==='2.0',
    svg:()=>bytes.length<=1048576 && /^\s*(<\?xml[^>]*>\s*)?<svg\b/i.test(head) && /<\/svg>\s*$/i.test(text()) &&
      !/<!|<\?|&\#|javascript:|data:|<\s*(?:\w+:)?(?:script|foreignObject|style|image|use|animate|set)\b|\bon\w+\s*=|href\s*=|url\s*\(/i.test(text().replace(/^\s*<\?xml [^>]+>/i,''))
  };
  checks.jpeg=checks.jpg; checks.stp=checks.step; checks.igs=checks.iges;
  if (/^(MZ|PK|#!|\x7fELF)/.test(head) || /<\s*(html|script|iframe)\b/i.test(head) ||
      !Object.hasOwn(checks,ext) || !checks[ext]()) throw badRequest('Unsupported file or invalid format. Check the file contents and extension.');
  return {name,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
}
