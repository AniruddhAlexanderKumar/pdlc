import type { DiagramSource } from '@sv/shared';
import { connectorBounds, diamondPoints, nodeFill } from './diagramGeometry';

// Construct an SVG from validated, structured data rather than serialising live DOM.
// In particular, labels must remain text even when they contain markup.
function escapeXml(value: string): string {
  return value.replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '\uFFFD').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]!);
}

export function diagramSvg(source: DiagramSource): string {
  const nodes = new Map(source.nodes.map(node => [node.id, node]));
  const edges = source.edges.map(edge => {
    const a = nodes.get(edge.from), b = nodes.get(edge.to);
    if (!a || !b) return '';
    const line = connectorBounds(a,b);
    return `<g><line x1="${line.x1}" y1="${line.y1}" x2="${line.x2}" y2="${line.y2}" stroke="#36586e" stroke-width="3" marker-end="url(#arrow)"/><text x="${(a.x + b.x) / 2 + 80}" y="${(a.y + b.y) / 2 + 32}" text-anchor="middle" font-size="20" fill="#17384e">${escapeXml(edge.label)}</text></g>`;
  }).join('');
  const boxes = source.nodes.map(node => {
    const label = node.label.length > 18 ? node.label.slice(0, 18) + '…' : node.label;
    const paint = `fill="${nodeFill(node)}" stroke="#6b91a4" stroke-width="2"`;
    const shape = node.shape === 'ellipse'
      ? `<ellipse cx="${node.x+80}" cy="${node.y+40}" rx="80" ry="40" ${paint}/>`
      : node.shape === 'diamond' ? `<polygon points="${diamondPoints(node).map(point => point.join(',')).join(' ')}" ${paint}/>`
        : `<rect x="${node.x}" y="${node.y}" width="160" height="80" rx="8" ${paint}/>`;
    return `<g>${shape}<text x="${node.x + 80}" y="${node.y + 46}" text-anchor="middle" font-size="18" fill="#17384e">${escapeXml(label)}</text></g>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1200" viewBox="0 0 1920 1200"><rect width="1920" height="1200" fill="white"/><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#36586e"/></marker></defs>${edges}${boxes}</svg>`;
}

export function exportFilename(title: string, extension: 'svg' | 'png' | 'json' | 'dxf' | 'mzr'): string {
  const stem = title.trim().replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 80) || 'diagram';
  return `${stem}.${extension}`;
}

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = filename; link.click();
  // Allow the browser to start the download before releasing the URL.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportDiagram(source: DiagramSource, title: string, format: 'svg' | 'png'): Promise<void> {
  const svg = new Blob([diagramSvg(source)], { type: 'image/svg+xml;charset=utf-8' });
  if (format === 'svg') { download(svg, exportFilename(title, format)); return; }
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(await svg.text());
  {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Could not render diagram for PNG export.'));
      image.src = url;
    });
    const canvas = document.createElement('canvas'); canvas.width = 1920; canvas.height = 1200;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('PNG export is not available in this browser.');
    context.drawImage(image, 0, 0);
    const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!png) throw new Error('Could not create PNG image.');
    download(png, exportFilename(title, format));
  }
}

/** Download a structured draft for manual recovery. Import is not supported yet. */
export function exportDraft(source: DiagramSource, title: string): void {
  download(new Blob([JSON.stringify({ title, source }, null, 2)], { type: 'application/json;charset=utf-8' }), exportFilename(title, 'json'));
}

/** Export the diagram to CAD drawing units, with its viewport Y axis flipped. */
export function diagramDxf(source: DiagramSource): string {
  const entities: (string | number)[] = [];
  const line = (layer: string, x1: number, y1: number, x2: number, y2: number) =>
    entities.push(0,'LINE',8,layer,10,x1,20,1200-y1,11,x2,21,1200-y2);
  const nodes = new Map(source.nodes.map(node => [node.id,node]));
  for (const edge of source.edges) {
    const from = nodes.get(edge.from), to = nodes.get(edge.to);
    if (!from || !to) continue;
    const {x1,y1,x2,y2} = connectorBounds(from,to);
    line('Connectors',x1,y1,x2,y2);
  }
  for (const node of source.nodes) {
    if (node.shape === 'ellipse') {
      entities.push(0,'ELLIPSE',100,'AcDbEntity',8,'Shapes',100,'AcDbEllipse',10,node.x+80,20,1160-node.y,30,0,
        11,80,21,0,31,0,40,.5,41,0,42,2*Math.PI);
    } else {
      const points = node.shape === 'diamond' ? diamondPoints(node)
        : [[node.x,node.y],[node.x+160,node.y],[node.x+160,node.y+80],[node.x,node.y+80]];
      points.forEach(([x,y],index) => {
        const [nextX,nextY] = points[(index+1)%points.length];
        line('Shapes',x,y,nextX,nextY);
      });
    }
    const label = node.label.replace(/[\\\p{Cc}\p{Zl}\p{Zp}]/gu,' ');
    entities.push(0,'TEXT',8,'Labels',10,node.x+15,20,1154-node.y,40,14,1,label || ' ');
  }
  return [0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1021',9,'$INSUNITS',70,0,0,'ENDSEC',
    0,'SECTION',2,'ENTITIES',...entities,0,'ENDSEC',0,'EOF',''].join('\r\n');
}

export function exportDiagramDxf(source: DiagramSource, title: string) {
  download(new Blob([diagramDxf(source)],{type:'application/dxf'}),exportFilename(title,'dxf'));
}
