import type { DiagramNode } from '@sv/shared';
import { diamondPoints, nodeFill } from './diagramGeometry';

export function DiagramShape({node,selected=false}: {node:DiagramNode;selected?:boolean}) {
  const paint = {fill:nodeFill(node),stroke:selected ? '#145aac' : '#6b91a4',strokeWidth:selected ? 5 : 2};
  if (node.shape === 'ellipse') return <ellipse cx={node.x+80} cy={node.y+40} rx={80} ry={40} {...paint} />;
  if (node.shape === 'diamond') return <polygon points={diamondPoints(node).map(point => point.join(',')).join(' ')} {...paint} />;
  return <rect x={node.x} y={node.y} width={160} height={80} rx={8} {...paint} />;
}
