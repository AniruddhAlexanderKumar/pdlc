// Run with the built-in planner on a disposable localhost stack.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const origin = process.env.SMOKE_URL || 'http://localhost:4000';
assert(['localhost', '127.0.0.1'].includes(new URL(origin).hostname));
let cookie = '';
async function api(path, body, expected = body ? 201 : 200) {
  const response = await fetch(origin + '/api' + path, {
    method: body ? 'POST' : 'GET', headers: { origin, cookie, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
  assert.equal(response.status, expected, path);
  return response.json();
}
await api('/auth/register', { name: 'Plan evaluation', email: randomUUID() + '@example.test',
  password: 'Safe9-' + randomUUID(), workspaceMode: 'solo', acceptedTerms: true });
import {identify} from '../src/services/studio-artifacts.ts';
import {makeModelStl} from '@sv/cad-core';
import {createHash} from 'node:crypto';
const project=await api('/projects/personal',{idea:'A mechanical assembly',requestId:randomUUID()});
const gltf='{"asset":{"version":"2.0"}} ';
const glb=Buffer.alloc(20+gltf.length);
glb.write('glTF');glb.writeUInt32LE(2,4);glb.writeUInt32LE(glb.length,8);
glb.writeUInt32LE(gltf.length,12);glb.write('JSON',16);glb.write(gltf,20);
const fixtures={
 stl:Buffer.from(makeModelStl({profile:'rectangle',width:12,depth:30,height:6})),
 obj:'v 0 0 0\nv 0 1 0\nv 1 0 0\nf 1 2 3\n',glb,gltf,
 step:"ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('test'),'2;1');\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;",
 iges:'Example'.padEnd(72)+'S      1\n'+'S      1'.padEnd(72)+'T      1\n',
 dxf:'0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n',
 svg:'<svg xmlns="http://www.w3.org/2000/svg"><rect width="12" height="10"/></svg>',
 png:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAEAQMAAACTPww9AAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAAADqYAAAXcJy6UTwAAAAGUExURQAA/////3vcmSwAAAABYktHRAH/Ai3eAAAAB3RJTUUH6gwODwoyZ0D2QQAAAAtJREFUCNdjYIAAAAAIAAEvIN0xAAAAJXRFWHRkYXRlOmNyZWF0ZQAyMDI2LTEyLTE0VDE1OjEwOjUwKzAwOjAwNWcFwAAAACV0RVh0ZGF0ZTptb2RpZnkAMjAyNi0xMi0xNFQxNToxMDo1MCswMDowMEQ6vXwAAAAodEVYdGRhdGU6dGltZXN0YW1wADIwMjYtMTItMTRUMTU6MTA6NTArMDA6MDATL5yjAAAAAElFTkSuQmCC','base64'),jpg:Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAAEAAQDAREAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAVAQEBAAAAAAAAAAAAAAAAAAAGCf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AD3VTB3/2Q==','base64'),
 pdf:'%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF',
 csv:'part,count\ncase,4\n',json:'{"parts":["case"]}'
};
fixtures.stp=fixtures.step;fixtures.igs=fixtures.iges;fixtures.jpeg=fixtures.jpg;
const large=Buffer.alloc(10485761);
for(const [ext,data] of Object.entries(fixtures)){
 const bytes=Buffer.from(data);
 const name='sample.'+ext;
 // Structure validation still rejects oversized, malformed and HTML payloads.
 for(const invalid of [large,Buffer.from('not a valid file'),Buffer.from('<html><script>bad()</script></html>')])
   assert.throws(()=>identify(name,invalid),undefined,ext);
 assert.deepEqual(identify(name,bytes),{name,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
 // Each supported format gets its own external design; the record itself is allowed now.
 const {document}=await api('/designs',{title:name,projectId:project.id,productId:null,format:'external'});
 const meta={expectedRevision:1,tool:'Test suite',version:'A',description:'Attachment transport sample',issues:'',subsystem:'',url:'',summary:'First export',name};
 const path=origin+'/api/designs/'+document.id;
 const upload=await fetch(path+'/external',{method:'POST',headers:{origin,cookie,'content-type':'application/octet-stream',
   'x-design-metadata':encodeURIComponent(JSON.stringify(meta))},body:bytes});
 assert.equal(upload.status,200+1,ext+': upload accepted after structure validation');
 const uploaded=await upload.json();
 assert.equal(uploaded.file.name,name);
 assert.equal(uploaded.file.bytes,bytes.length);
 assert.match(uploaded.file.sha256,/^[0-9a-f]{64}$/);
 assert.equal(uploaded.file.scanStatus,'unscanned');
 // Author download works and carries the hardened attachment headers.
 const response=await fetch(path+'/revisions/2/original',{headers:{origin,cookie}});
 assert.equal(response.status,200,ext);
 assert.equal(response.headers.get('x-content-type-options'),'nosniff');
 assert.match(response.headers.get('content-disposition'),/attachment/);
 assert.match(response.headers.get('x-file-warning'),/has not undergone antivirus certification/);
 assert.match(response.headers.get('content-security-policy'),/default-src 'none'/);
 assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
 assert.equal((await api('/designs/'+document.id)).document.headRevision,2);
 console.log('PASS format validation, upload and hardened download',ext);
}
