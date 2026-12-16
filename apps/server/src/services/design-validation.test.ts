import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { diagramSourceSchema } from './design-validation.js';
test('diagram source rejects duplicate IDs, dangling and self edges, unknown versions and invalid coordinates',()=>{
 const a=randomUUID(),b=randomUUID(),e=randomUUID();const source={schemaVersion:1,nodes:[{id:a,label:'A',x:0,y:0},{id:b,label:'B',x:100,y:100}],edges:[{id:e,from:a,to:b,label:'link'}]};
 assert(diagramSourceSchema.safeParse(source).success);
 assert(!diagramSourceSchema.safeParse({...source,schemaVersion:2}).success);
 assert(!diagramSourceSchema.safeParse({...source,nodes:[source.nodes[0],source.nodes[0]]}).success);
 assert(!diagramSourceSchema.safeParse({...source,edges:[{...source.edges[0],to:randomUUID()}]}).success);
 assert(!diagramSourceSchema.safeParse({...source,edges:[{...source.edges[0],to:a}]}).success);
 assert(!diagramSourceSchema.safeParse({...source,nodes:[{...source.nodes[0],x:-1}]}).success);
 assert(!diagramSourceSchema.safeParse({...source,arbitrary:'unexpected'}).success);
 assert(diagramSourceSchema.safeParse({...source,nodes:[{...source.nodes[0],shape:'ellipse',color:'#c7f4eb'},source.nodes[1]]}).success);
 assert(!diagramSourceSchema.safeParse({...source,nodes:[{...source.nodes[0],color:'url(https://example.test)'},source.nodes[1]]}).success);
});

import {modelSourceSchema} from './design-validation.js';
import {frameSchema} from './studio-artifacts.js';
test('legacy dimensions, stable identifiers and bounded assemblies',()=>{
  const base={schemaVersion:1,profile:'rectangle',width:24,depth:10,height:7};
  assert.deepEqual(modelSourceSchema.parse(base),base);
  const p={id:randomUUID(),name:'Base',profile:'circle',width:25,depth:20,height:10,x:5,y:0,z:1,rotation:90};
  assert(modelSourceSchema.safeParse({...base,unit:'in',parts:[p]}).success);
  for(const bad of [{width:-1},{height:Infinity},{depth:2001},{rotation:361},{unit:'px'},{parts:[p,p]},{id:p.id,parts:[p]},{parts:[{...p,x:-10001}]}])
    assert(!modelSourceSchema.safeParse({...base,...bad}).success);
});
test('frame style and bounds validated independently of user preference',()=>{
  const c={id:randomUUID(),label:'Next',type:'Button',x:10,y:10,width:300,height:38,fontSize:18,fill:'#abc123'};
  const check=(width:number,control:unknown)=>frameSchema.safeParse({schemaVersion:1,nodes:[],edges:[],screens:[
    {id:randomUUID(),name:'Test',size:'mobile',width,height:600,elements:[control]}]}).success;
  assert(check(320,c));
  assert(!check(280,c));assert(!check(4097,c));assert(!check(320,{...c,fill:'url(x)'}));assert(!check(320,{...c,fontSize:0}));
});
