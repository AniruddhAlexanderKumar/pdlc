import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { diagramDxf, diagramSvg, exportFilename } from './export';
import { alignNodes } from './diagramGeometry';
import type { DiagramSource } from '@sv/shared';

test('SVG export escapes user text and includes nodes and connectors', () => {
  const source: DiagramSource = {schemaVersion:1, nodes:[
    {id:'a',label:'<script>&\u0000',x:0,y:0},{id:'b',label:'Second',x:200,y:100}
  ], edges:[{id:'e',from:'a',to:'b',label:'A & B'}]};
  const svg = diagramSvg(source);
  assert.match(svg, /&lt;script&gt;&amp;/); assert.doesNotMatch(svg, /<script>/);
  assert.doesNotMatch(svg, /\u0000/); assert.match(svg, /A &amp; B/); assert.match(svg, /<line /); assert.match(svg, /Second/);
});
test('export filenames do not contain path separators', () => {
  assert.equal(exportFilename('../my/design', 'png'), 'mydesign.png');
  assert.equal(exportFilename('...', 'svg'), 'diagram.svg');
});

test('styled boxes survive SVG and CAD export, and alignment leaves unrelated boxes alone', () => {
  const source: DiagramSource = {schemaVersion:1, nodes:[
    {id:'a',label:'Oval\ncaption',x:20,y:20,shape:'ellipse',color:'#c7f4eb'},
    {id:'b',label:'Decision',x:180,y:40,shape:'diamond'},
    {id:'c',label:'Other',x:480,y:65}
  ], edges:[{id:'e',from:'a',to:'b',label:''}]};
  const aligned = alignNodes(source,['a','b'],'y');
  assert.deepEqual(aligned.nodes.map(node => node.y),[20,20,65]);
  assert.equal(source.nodes[1].y,40);
  assert.match(diagramSvg(aligned),/<ellipse .*#c7f4eb/);
  assert.match(diagramSvg(aligned),/<polygon /);
  const dxf = diagramDxf(aligned);
  assert.match(dxf,/0\r\nELLIPSE\r\n/);
  assert.match(dxf,/0\r\nLINE\r\n/);
  assert.match(dxf,/1\r\nOval caption\r\n/);
  assert.match(dxf,/0\r\nEOF\r\n$/);
});

import { materializrProject } from './materializr';

test('Materializr writes closed profiles in local millimetres on independent planes', () => {
  const base = {schemaVersion:1, profile:'rectangle', width:24, depth:8, height:12, unit:'in'} as const;
  const part = {id:'private-id',name:'Post',width:10,depth:2,height:30,x:-3,y:4,z:9,rotation:-90};
  const file = materializrProject({...base, parts:[
    {...part,profile:'circle'}, {...part,profile:'triangle',name:'Brace'}
  ]});
  assert.ok(file.startsWith('MATERIALIZR_PROJECT v2\nBODY_COUNT 0\nSKETCH_COUNT 3\n'));
  assert.ok(file.includes('P 3 24 8 0 0 -1\nP 4 0 8 0 0 -1'));
  assert.ok(file.includes('L 8 4 1 0 0'));
  assert.ok(file.includes('PLANE -3 4 9 0 0 1 0 -1 0 1 0 0'));
  assert.ok(file.includes('CIRCLE_COUNT 1\nC 2 1 5 0'));
  assert.ok(file.includes('P 3 5 2 0 0 -1'));
  assert.ok(file.includes('L 6 3 1 0 0'));
  assert.ok(file.endsWith('SKETCH_END\nEND\n'));
  assert.equal(file.match(/^SKETCH_END$/gm)?.length,3);
  assert.doesNotMatch(file,/private-id/);
  assert.throws(()=>materializrProject({...base,rotation:NaN}));
});

test('Materializr names cannot introduce records or disclose part notes', () => {
  const file = materializrProject({schemaVersion:1,profile:'circle',width:2,height:4,depth:5,
    name:'A"\r\nEND\u2028BODY_COUNT 9\u0000',note:'private note',material:'private material'});
  assert.equal(file.match(/^END$/gm)?.length,1);
  assert.equal(file.match(/^BODY_COUNT/gm)?.length,1);
  assert.equal(file.match(/"/g)?.length,2);
  assert.doesNotMatch(file,/private|\r|\u0000|\u2028/);
});
