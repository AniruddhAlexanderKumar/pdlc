/** Versioned, editable source for the initial conceptual diagram editor. */
export const DIAGRAM_SHAPES = ['box', 'ellipse', 'diamond'] as const;
export type DiagramNode = {
  id: string; label: string; x: number; y: number;
  shape?: typeof DIAGRAM_SHAPES[number]; color?: string;
};
export type DiagramEdge = { id: string; from: string; to: string; label: string };
export type DiagramSource = { entries?:{id:string;type:string;fields:{label:string;value:string}[]}[]; screens?: Screen[]; external?: ExternalRevision; schemaVersion: 1; nodes: DiagramNode[]; edges: DiagramEdge[] };
export type ModelSource = {
  schemaVersion: 1;
  profile: 'rectangle' | 'circle' | 'triangle';
  width: number;
  depth: number;
  height: number;
};
export type DesignKind = 'diagram' | 'model';
export type DesignDocument = {
  id: string; title: string; kind: DesignKind; ownerId: string | null; ownerName: string | null;
  projectId: string | null; productId: string | null;
  /** Journey activity this design was attached to from the Journey or the Assistant. */
  journeyActivityId?: string | null;
  headRevision: number;
  createdAt: string; updatedAt: string; canEdit: boolean;
};
export type DesignDetail<Source = DiagramSource> = { document: DesignDocument; source: Source };
export type DesignRevision = { revision: number; summary: string; authorName: string | null; createdAt: string };

export const frameControls = ['Text','Button','Input','Card','Rectangle','Image'] as const;
export type FrameControl = {
  id:string; type:typeof frameControls[number]; label:string; x:number; y:number; width:number; height:number;
  target?:string; image?:string;
};
export type Screen = {id:string; name:string; size:'mobile'|'desktop'; elements:FrameControl[]};
export type ExternalRevision = {
  tool:string; version:string; subsystem:string; url:string; description:string; issues:string;
  file?:{name:string; bytes:number; sha256:string};
};
export const studioAdvice = {
  physical:'Sketch the product or model a simple solid. Record materials and fit.',
  mechanical:'Model the part and compare dimensioned views. Document joints in an assembly diagram.',
  electronics:'Map components, signal paths and power interfaces in a block diagram. Attach specialist schematics for review.',
  software:'Create a wireframe and connect screens to test a user flow.',
  digital:'Create a wireframe for each user role and diagram data handoffs.',
  marketplace:'Map both sides of a transaction and prototype their screens.',
  research:'Diagram the proposed study workflow and record assumptions separately from results.',
  hybrid:'Map subsystem interfaces and prototype the companion screens.',
  service:'Start a service blueprint with customer actions and staff handoffs.',
  other:'Map a possible experience in a concept diagram.'
} satisfies Record<import('./adaptiveJourney.js').AdaptiveCategory,string>;
