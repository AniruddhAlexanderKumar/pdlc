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
