/** Versioned, editable source for the initial conceptual diagram editor. */
export const DIAGRAM_SHAPES = ['box', 'ellipse', 'diamond'] as const;
export type DiagramNode = {
  id: string; label: string; x: number; y: number;
  shape?: typeof DIAGRAM_SHAPES[number]; color?: string;
};
export type DiagramEdge = { id: string; from: string; to: string; label: string };
export type DiagramSource = { entries?:{id:string;type:string;fields:{label:string;value:string}[]}[]; screens?: Screen[]; external?: ExternalRevision; schemaVersion: 1; nodes: DiagramNode[]; edges: DiagramEdge[] };
export type ModelPart = {
  id:string; name:string; group?:string; tolerance?:string; material?:string; note?:string;
  x:number; y:number; z:number; rotation:number;
  profile: 'rectangle' | 'circle' | 'triangle';
  width: number;
  depth: number;
  height: number;
};
export type ModelSource = Pick<ModelPart,'width'|'depth'|'height'|'profile'> & Partial<Omit<ModelPart,'width'|'depth'|'height'|'profile'>> & {
  schemaVersion:1; parts?:ModelPart[]; unit?:'mm'|'cm'|'m'|'in';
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
/** Security metadata for an unscanned original file on the head revision. */
export type DesignFileInfo = {
  revision: number;
  name: string;
  bytes: number;
  sha256: string;
  /** Always 'unscanned' — format validation is not antivirus certification. */
  scanStatus: 'unscanned';
  warning: string;
  /** True once the uploader explicitly confirmed sharing with project members. */
  sharedAcked: boolean;
  uploadedBySelf: boolean;
};
export type DesignDetail<Source = DiagramSource> = { document: DesignDocument; source: Source; file?: DesignFileInfo };
export type DesignRevision = { revision: number; summary: string; authorName: string | null; createdAt: string };

/** Shown wherever a user-provided original file is uploaded or downloaded. */
export const ORIGINAL_FILE_WARNING =
  'This file was provided by a user. It has been checked against the supported format list, ' +
  'but it has not undergone antivirus certification. Download only if you trust the sender.';
/** The exact acknowledgement a user must confirm before sharing an unscanned original. */
export const ORIGINAL_FILE_SHARE_ACK =
  'I understand this file has not undergone antivirus certification, may contain malware, and I choose to share it with project members under my responsibility.';
/** Formats accepted for original-file uploads (structure-checked; executables rejected). */
export const ORIGINAL_FILE_TYPES = ['png', 'jpg', 'jpeg', 'pdf', 'step', 'stp', 'iges', 'igs', 'dxf', 'glb', 'gltf', 'stl', 'obj', 'csv', 'json', 'svg'] as const;

export const frameControls = ['Text','Button','Input','Card','Rectangle','Image'] as const;
export type FrameControl = {
  id:string; type:typeof frameControls[number]; label:string; x:number; y:number; width:number; height:number;
  target?:string; image?:string; fill?:string; ink?:string; fontSize?:number; radius?:number; bold?:boolean;
};
export type Screen = {id:string; name:string; size:'mobile'|'desktop'; width?:number;height?:number; elements:FrameControl[]};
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

export type DesignLevel='beginner'|'intermediate'|'advanced';
export const studioKits={
  physical:['Product layout','Purpose','Parts','Fit check'],
  mechanical:['Assembly plan','Base','Moving part','Clearance check'],
  electronics:['Functional blocks','Input','Controller','Output'],
  software:['User flow','Start','Main action','Confirmation'],
  digital:['Data flow','User input','Processing','Result'],
  marketplace:['Matching flow','Request','Match','Fulfilment'],
  service:['Service blueprint','Customer action','Staff response','Follow-up'],
  research:['Study plan','Question','Observations','Analysis'],
  hybrid:['Interface map','Device','Interface','Companion app'],
  other:['Concept map','Problem','Possible approach','Open question']
} satisfies Record<import('./adaptiveJourney.js').AdaptiveCategory,string[]>;
