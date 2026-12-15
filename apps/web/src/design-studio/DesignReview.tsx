import {ExternalSummary,ReviewActions} from './ArtifactEditor';
import {Wireframes} from './Wireframes';
import { DiagramShape } from './DiagramShape';
import { connectorBounds } from './diagramGeometry';
import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { makeModelStl } from '@sv/cad-core';
import type { DesignDetail, DesignRevision, DiagramSource, ModelSource } from '@sv/shared';
import { get, post } from '../api/client';
import { useActiveProject, useProjectHref } from '../personal-workspace/context';
import { useSession } from '../api/hooks';
import { StlViewer } from '../cad/StlViewer';
import { Button, Card, Select, Spinner, Textarea } from '../components/ui';

type Source = ModelSource | DiagramSource;
type Pin = {x:number;y:number};
type Note = {id:string; body:string; x:number|null;y:number|null; author:string|null;createdAt:string};

export function DesignReviewPage() {
  const me = useSession();
  const { id='' } = useParams();
  const [params] = useSearchParams();
  const active = useActiveProject();
  const key = ['studio-review', me.workspace.id, id, active?.id];
  const document = useQuery({queryKey:key,queryFn:() => get<DesignDetail<Source>>(`/designs/${id}${active ? `?projectId=${active.id}` : ''}`),enabled:!me.demo});
  if (me.demo) return <p className="p-6">Design reviews are available in an account.</p>;
  if (document.isPending) return <Spinner label="Loading design" />;
  if (document.isError) return <p role="alert" className="p-6">{document.error.message}</p>;
  const revision = params.get('version') ?? String(document.data.document.headRevision);
  return <RevisionReview key={key.join(':')+':'+revision} detail={document.data} revision={revision} />;
}

function RevisionReview({ detail, revision }: {detail:DesignDetail<Source>;revision:string}) {
  const {document} = detail;
  const projectHref = useProjectHref();
  const base = `/designs/${document.id}`;
  const path = `${base}/revisions/${revision}`;
  const qc = useQueryClient();
  const [,setParams] = useSearchParams();
  const me = useSession();
  const versions = useQuery({queryKey:['design-revisions',me.workspace.id,document.id],queryFn:() => get<DesignRevision[]>(base+'/revisions')});
  const version = useQuery({queryKey:['studio-version',me.workspace.id,document.id,revision],queryFn:() => get<{source:Source}>(path)});
  const notesKey = ['studio-notes',me.workspace.id,document.id,revision];
  const notes = useQuery({queryKey:notesKey,queryFn:() => get<Note[]>(path+'/notes'),enabled:version.isSuccess});
  const [body,setBody] = useState('');
  const [pin,setPin] = useState<Pin|null>(null);
  const [marking,setMarking] = useState(false);
  const [share,setShare] = useState('');
  const [compare,setCompare] = useState('');
  const source = version.data?.source;
  const comparison = useQuery({
    queryKey:['studio-version',me.workspace.id,document.id,compare],
    queryFn:() => get<{source:Source}>(base+'/revisions/'+compare),
    enabled:Boolean(compare)
  });
  const model = useMemo(() => source && 'profile' in source ? makeModelStl(source) : null,[source]);
  const save = useMutation({
    mutationFn:() => post(path+'/notes',{body,...(pin ? {pin} : {})}),
    onSuccess:() => {setBody('');setPin(null);void qc.invalidateQueries({queryKey:notesKey});}
  });
  const project = document.projectId;
  return <main className="mx-auto max-w-6xl space-y-4 p-4 md:p-6">
    <Link className="text-sm text-blue-700 underline dark:text-blue-300" to={project ? projectHref(`/designs?project=${project}${document.journeyActivityId?'&step='+document.journeyActivityId:''}`) : '/designs'}>Back to Design Studio</Link>
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-2xl font-semibold">{document.title}</h1><p className="text-sm text-zinc-600 dark:text-zinc-400">Design review · Version {revision}</p></div>
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" onClick={async () => {
          try {await navigator.clipboard.writeText(new URL(projectHref(`${base}/review?version=${revision}`),location.origin).href);setShare('Review link copied.');}
          catch {setShare('Copy this review’s URL from the address bar.');}
        }}>Copy review link</Button>
        <Link className="self-center text-sm text-blue-700 underline dark:text-blue-300" to={projectHref(base)}>Open editor</Link>
        {document.productId && <Link className="self-center text-sm text-blue-700 underline dark:text-blue-300"
          to={`/products/${document.productId}/materials`}>Product materials and BOM</Link>}
      </div>
    </header>
    {share && <p role="status" className="text-sm">{share}</p>}
    {versions.data && <label className="block max-w-xs text-sm">Revision<Select value={revision} onChange={event => {
      setParams({version:event.target.value});
    }}>{!versions.data.some(item => String(item.revision)===revision) && <option value={revision}>Version {revision}</option>}
    {versions.data.map(item => <option value={item.revision} key={item.revision}>Version {item.revision}{item.summary ? ' · '+item.summary : ''}</option>)}</Select></label>}
    {version.isPending && <Spinner label="Loading revision" />}
    {version.isError && <p role="alert">{version.error.message}</p>}
    {source && <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Card className="min-w-0 space-y-3 p-4">
        {model && <StlViewer bytes={model} autoRotate={false} inspect />}
        {model && <a className="inline-block text-sm text-blue-700 underline dark:text-blue-300"
          href={`/api${path}/stl`}>Download this version as STL</a>}
        {versions.data && versions.data.length > 1 && <div className="space-y-2 rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-700">
          <label className="block max-w-xs">Compare with<Select value={compare} onChange={event => setCompare(event.target.value)}>
            <option value="">Choose a version</option>
            {versions.data.filter(item => String(item.revision)!==revision).map(item => <option key={item.revision} value={item.revision}>Version {item.revision}</option>)}
          </Select></label>
          {compare && comparison.isPending && <p role="status">Loading comparison…</p>}
          {comparison.isError && <p role="alert">{comparison.error.message}</p>}
          {comparison.data && <RevisionComparison current={source} previous={comparison.data.source} revision={revision} compare={compare} />}
        </div>}
        {'entries' in source && source.entries?.map(entry=><details key={entry.id}><summary>{entry.type} · {entry.fields[0].value}</summary>
          {entry.fields.map((f,i)=><p key={i}>{f.label} · {f.value}</p>)}</details>)}
        <ReviewActions path={path} current={Number(revision)===document.headRevision}/>
        {'external' in source && source.external && <ExternalSummary key={revision} value={source.external} path={path}/>}
        {'screens' in source && source.screens && <Wireframes key={revision} source={source}/>}
        {'nodes' in source && !source.external && !source.screens && <>
          <Button size="sm" variant="secondary" aria-pressed={marking} onClick={() => setMarking(!marking)}>Place pin</Button>
          {marking && <p className="text-sm">Choose a point on the diagram. With a keyboard, press Enter or Space to pin the center.</p>}
          <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-slate-100 dark:bg-zinc-800">
            <DiagramSnapshot source={source} />
            {notes.data?.filter(note => note.x !== null && note.y !== null).map((note,index) =>
              <a key={note.id} aria-label={`Open pinned comment ${index+1}`} href={`#comment-${note.id}`}
                className="absolute grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-blue-700 text-xs font-bold text-white"
                style={{left:`${note.x!*100}%`,top:`${note.y!*100}%`}}>{index+1}</a>)}
            {pin && <span aria-label="Draft pin" className="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-500" style={{left:`${pin.x*100}%`,top:`${pin.y*100}%`}} />}
            {marking && <button type="button" aria-label="Pin a point on the diagram" className="absolute inset-0 cursor-crosshair" onClick={event => {
              const box = event.currentTarget.getBoundingClientRect();
              const clamp = (value:number) => Math.max(0,Math.min(1,value));
              setPin(event.detail === 0 ? {x:.5,y:.5} : {x:clamp((event.clientX-box.left)/box.width),y:clamp((event.clientY-box.top)/box.height)});
              setMarking(false);
            }} />}
          </div>
        </>}
      </Card>
      <Card className="min-w-0 space-y-3 p-4">
        <h2 className="font-semibold">Version comments</h2>
        <form className="space-y-2" onSubmit={event => {event.preventDefault();if (body.trim() && !save.isPending) save.mutate();}}>
          <label className="block text-sm">Comment<Textarea value={body} onChange={e => setBody(e.target.value)} maxLength={1200} rows={3} required /></label>
          {pin && <Button size="sm" variant="ghost" onClick={() => setPin(null)}>Remove draft pin</Button>}
          <Button type="submit" loading={save.isPending} disabled={!body.trim()}>Post comment</Button>
        </form>
        {(save.error || notes.error) && <p role="alert">{(save.error || notes.error)?.message}</p>}
        {notes.isSuccess && notes.data.length === 0 && <p className="text-sm text-zinc-600 dark:text-zinc-400">No comments on this version yet.</p>}
        {notes.data?.map(note => <article id={`comment-${note.id}`} key={note.id} className="scroll-mt-3 border-t border-zinc-200 pt-3 dark:border-zinc-700">
          <p className="text-xs font-semibold">{note.author ?? 'Former member'} · {new Date(note.createdAt).toLocaleDateString()}</p>
          <p className="whitespace-pre-wrap break-words text-sm">{note.body}</p>
        </article>)}
      </Card>
    </div>}
  </main>;
}

function RevisionComparison({current,previous,revision,compare}: {current:Source;previous:Source;revision:string;compare:string}) {
  const rows = 'profile' in current && 'profile' in previous
    ? [
        ['Profile',current.profile,previous.profile],
        ['Width or diameter (mm)',current.width,previous.width],
        ['Height (mm)',current.height,previous.height],
        ['Depth (mm)',current.profile === 'circle' ? current.width : current.depth,previous.profile === 'circle' ? previous.width : previous.depth]
      ]
    : 'external' in current && 'external' in previous && current.external && previous.external
      ? [['File',current.external.file?.name,previous.external.file?.name],['Version',current.external.version,previous.external.version],
        ['Tool',current.external.tool,previous.external.tool],['Description',current.external.description,previous.external.description],
        ['Issues',current.external.issues,previous.external.issues],['Reference',current.external.url,previous.external.url]]
    : 'screens' in current && 'screens' in previous && current.screens && previous.screens
      ? [['Screens',current.screens.length,previous.screens.length],['Controls',current.screens.flatMap(s=>s.elements).length,previous.screens.flatMap(s=>s.elements).length]]
    : 'nodes' in current && 'nodes' in previous
      ? [['Diagram boxes',current.nodes.length,previous.nodes.length],['Connections',current.edges.length,previous.edges.length],
         ['Added',current.nodes.filter(n=>!previous.nodes.some(p=>p.id===n.id)).map(n=>n.label).join(', '),''],
         ['Removed','',previous.nodes.filter(p=>!current.nodes.some(n=>p.id===n.id)).map(p=>p.label).join(', ')],
         ...current.nodes.flatMap(n=>{const old=previous.nodes.find(p=>p.id===n.id);return old&&old.label!==n.label?[['Label',n.label,old.label]]:[];})]
      : [];
  return <div tabIndex={0} role="region" aria-label="Version comparison" className="overflow-auto"><table className="w-full text-left text-sm [overflow-wrap:anywhere]">
    <thead><tr><th scope="col">Property</th><th scope="col">Version {revision}</th><th scope="col">Version {compare}</th></tr></thead>
    <tbody>{rows.map(([label,value,old]) => <tr key={label} className="border-t border-zinc-200 dark:border-zinc-700">
      <th className="py-1 font-medium" scope="row">{label}</th><td>{value}</td><td>{old}</td>
    </tr>)}</tbody>
  </table></div>;
}

function DiagramSnapshot({source}: {source:DiagramSource}) {
  const nodes = new Map(source.nodes.map(node => [node.id,node]));
  const minX = Math.min(0,...source.nodes.map(node => node.x))-20;
  const minY = Math.min(0,...source.nodes.map(node => node.y))-20;
  const maxX = Math.max(160,...source.nodes.map(node => node.x+140))+20;
  const maxY = Math.max(120,...source.nodes.map(node => node.y+48))+20;
  return <svg role="img" aria-label="Saved diagram" viewBox={`${minX} ${minY} ${maxX-minX} ${maxY-minY}`} className="h-full w-full" preserveAspectRatio="xMidYMid meet">
    {source.edges.map(edge => {
      const from = nodes.get(edge.from), to = nodes.get(edge.to);
      return from && to ? <line key={edge.id} {...connectorBounds(from,to)} stroke="#64748b" strokeWidth="2" /> : null;
    })}
    {source.nodes.map(node => <g key={node.id}><DiagramShape node={node} />
      <text x={node.x+80} y={node.y+46} textAnchor="middle" fill="#172554" fontSize="12">{node.label.length>19 ? node.label.slice(0,18)+'…' : node.label}</text>
    </g>)}
  </svg>;
}
