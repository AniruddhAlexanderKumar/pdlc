import type { DiagramNode, DiagramSource } from '@sv/shared';

export const DIAGRAM_COLORS = ['#eaf4f8', '#c7f4eb', '#fee8bc', '#eadcff', '#ffdde6'];
export const nodeFill = (node: DiagramNode) => node.color && /^#[0-9a-f]{6}$/i.test(node.color) ? node.color : DIAGRAM_COLORS[0];

export function diamondPoints(node: DiagramNode) {
  return [[node.x+80,node.y],[node.x+160,node.y+40],[node.x+80,node.y+80],[node.x,node.y+40]];
}

export function connectorBounds(a: DiagramNode, b: DiagramNode) {
  const dx = b.x-a.x;
  const dy = b.y-a.y;
  const rx = Math.abs(dx)/80;
  const ry = Math.abs(dy)/40;
  const ratio = (node: DiagramNode) => Math.max(1, node.shape === 'ellipse' ? Math.hypot(rx,ry)
    : node.shape === 'diamond' ? rx+ry : Math.max(rx,ry));
  const start = ratio(a);
  const end = ratio(b);
  return { x1:a.x+80+dx/start, y1:a.y+40+dy/start, x2:b.x+80-dx/end, y2:b.y+40-dy/end };
}

export function alignNodes(source: DiagramSource, ids: readonly string[], axis: 'x' | 'y'): DiagramSource {
  const selected = source.nodes.filter(node => ids.includes(node.id));
  if (selected.length < 2) return source;
  const edge = Math.min(...selected.map(node => node[axis]));
  if (selected.every(node => node[axis] === edge)) return source;
  return {...source,nodes:source.nodes.map(node => ids.includes(node.id) ? {...node,[axis]:edge} : node)};
}
