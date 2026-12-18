import { useProjectHref } from '../personal-workspace/context';
import { materializrProject } from './materializr';
import { download, exportFilename } from './export';
import {formatMoney,materialLineCost,type JourneyPartQuote} from '@sv/shared';
import {useJourneyRecords} from '../api/journeyRecords';
import {PartDrawing,display,factors,type Unit} from './PartDrawing';
import {useDesignLevel} from './Level';
import type {ModelPart} from '@sv/shared';
import {Recovery} from './Recovery';
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useBlocker } from 'react-router';
import { makeModelStl } from '@sv/cad-core';
import type { DesignDetail, DesignRevision, ModelSource } from '@sv/shared';
import { get, post, put } from '../api/client';
import { journeyKeys } from '../api/projectJourney';
import { recordsKey } from '../api/journeyRecords';
import { StlViewer } from '../cad/StlViewer';
import { Button, Card, Input, Select } from '../components/ui';

const dimensions = ['width', 'depth', 'height'] as const;
type Assembly={list:ModelPart[];unit:Unit};
function unpack({schemaVersion,parts,unit,...main}:ModelSource):Assembly{
  return {unit:unit??'mm',list:[{id:crypto.randomUUID(),name:'Base',x:0,y:0,z:0,rotation:0,...main},...parts??[]]};
}

export function ModelEditor({ initial, workspaceId }: { initial: DesignDetail<ModelSource>; workspaceId: string }) {
  const projectHref = useProjectHref();
  const [saved,setSaved]=useState(initial);
  const [baseline,setBaseline]=useState(()=>unpack(initial.source));
  const [state,setState]=useState(baseline);
  const parts=useJourneyRecords(initial.document.projectId).data?.records.filter(r=>r.kind==='part')??[];
  const [solo,focus]=useState(false);
  const [selected,select]=useState('');
  const [undo,back]=useState<Assembly[]>([]),[redo,forward]=useState<Assembly[]>([]);
  const {level}=useDesignLevel(initial.document.projectId);
  const {unit,list}=state;
  const part=list.find(p=>p.id===selected)??list[0];
  const {profile}=part;
  function update(next:Assembly){
    back([...undo.slice(-29),state]);forward([]);setState(next);
  }
  function patch(change:Partial<ModelPart>){
    update({...state,list:list.map(p=>p===part?{...p,...change}:p)});
  }
  function add(copy:boolean){
    const item:ModelPart={...(copy?part:{profile:'rectangle',width:20,height:20,depth:20,rotation:0,y:0,z:0}),
      id:crypto.randomUUID(),name:'Part '+(list.length+1),x:Math.min(10000,part.x+part.width+5)};
    update({...state,list:[...list,item]});select(item.id);
  }
  const [summary, setSummary] = useState('');
  const qc = useQueryClient();
  const { document } = saved;
  const path = `/designs/${document.id}`;
  const historyKey = ['design-revisions', workspaceId, document.id];
  const history = useQuery({ queryKey: historyKey, queryFn: () => get<DesignRevision[]>(path + '/revisions') });

  const draft:ModelSource={schemaVersion:1,...list[0],unit,parts:list.slice(1)};
  const dirty=JSON.stringify(state)!==JSON.stringify(baseline);
  const geometry=useMemo(()=>{
    try{
      if(list.some(p=>!p.name.trim()))throw Error('Name each part before saving.');
      const all=makeModelStl(draft);
      return {bytes:solo&&list.length>1?makeModelStl(part):all};
    }catch(e){return {problem:e instanceof Error?e.message:'Could not build this model.'};}
  },[state,part,solo]);
  function receive(next: DesignDetail<ModelSource>) {
    setSaved(next);
    const received=unpack(next.source);
    setBaseline(received);setState(received);back([]);forward([]);
    setSummary('');
    qc.setQueryData(['design', workspaceId, document.id], next);
    void qc.invalidateQueries({ queryKey: historyKey });
    if (document.productId) {
      void qc.invalidateQueries({ queryKey: ['designs', workspaceId, 'product-models', document.productId] });
    }
    if (document.projectId) {
      void qc.invalidateQueries({ queryKey: recordsKey(document.projectId) });
      void qc.invalidateQueries({ queryKey: journeyKeys.project(document.projectId) });
    }
  }

  const save = useMutation({
    mutationFn: () => put<DesignDetail<ModelSource>>(path, { expectedRevision: document.headRevision, source: draft, summary }),
    onSuccess: receive
  });
  const restore = useMutation({
    mutationFn: (version: number) => post<DesignDetail<ModelSource>>(`${path}/revisions/${version}/restore`, { expectedRevision: document.headRevision }),
    onSuccess: next => { save.reset(); receive(next); }
  });
  const busy = save.isPending || restore.isPending;
  const locked = busy || !document.canEdit;
  useEffect(()=>{
    if(!dirty||locked||!geometry.bytes||save.isError)return;
    const timer=setTimeout(()=>save.mutate(),5000);
    return ()=>clearTimeout(timer);
  },[state,summary,locked,dirty,save.isError]);
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    (dirty || busy) && currentLocation.pathname !== nextLocation.pathname
  );
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (!busy && window.confirm('Discard unsaved changes to this model?')) blocker.proceed();
    else blocker.reset();
  }, [blocker, busy]);
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (dirty || busy) { event.preventDefault(); event.returnValue = ''; }
    };
    const beforeSession = (event: Event) => {
      if (busy || (dirty && !window.confirm('Discard unsaved changes to this model?'))) event.preventDefault();
    };
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('sv:before-session-change', beforeSession);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      window.removeEventListener('sv:before-session-change', beforeSession);
    };
  }, [dirty, busy]);

  return <div className="mx-auto max-w-6xl space-y-4 p-4 md:p-6">
    <Recovery doc={document} dirty={dirty} draft={{state,summary}} apply={v=>{
      if(v.state)update(v.state);
      else {
        const old=v as unknown as {profile:ModelPart['profile'];values:Record<typeof dimensions[number],string>};
        patch({profile:old.profile,width:+old.values.width,depth:+old.values.depth,height:+old.values.height});
      }
      setSummary(v.summary);
    }}/>
    <header>
      {document.productId && <Link className="mb-2 inline-block text-sm font-medium text-blue-700 underline dark:text-blue-300"
        to={`/products/${document.productId}/cad?mode=studio`}>Back to product models</Link>}
      <h1 className="text-2xl font-semibold">{document.title}</h1>
      <p role="status" className="text-sm text-zinc-500">Version {document.headRevision} · {busy ? 'Saving…' : dirty ? 'Unsaved changes' : document.canEdit ? 'Saved' : 'Read only'}</p>
    </header>
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,22rem)]">
      <Card className="min-w-0 overflow-hidden p-3 lg:sticky lg:top-4 lg:max-h-[85dvh] lg:self-start lg:overflow-y-auto">
        {list.length>1&&<label><input type="checkbox" checked={solo} onChange={e=>focus(e.target.checked)}/> Show selected part only in preview</label>}
        <h2 className="mb-2 font-semibold">3D preview</h2>
        <p className="mb-3 break-words rounded-lg bg-blue-50 p-3 text-sm text-blue-950 dark:bg-blue-950 dark:text-blue-100">
          <strong>{part.name}</strong> · {profile==='circle' ? 'Diameter × height' : 'Width × depth × height'}
          <span className="block text-base font-semibold tabular-nums">
            {display(part.width,unit)} × {profile!=='circle' && <>{display(part.depth,unit)} × </>}{display(part.height,unit)} {unit}
          </span>
        </p>
        {geometry.bytes&&<PartDrawing part={part} unit={unit} revision={document.headRevision} dirty={dirty} title={document.title} source={draft}/>}
        {list.length>1&&<p className="text-sm">Separate solids. Overlaps are not merged. Drawings show the selected part in local coordinates.</p>}
        {geometry.bytes ? <StlViewer bytes={geometry.bytes} autoRotate={false} /> : <p className="p-3 text-sm">Enter the model dimensions to see a preview.</p>}
      </Card>
      <Card className="space-y-3 p-4">
        <h2 className="font-semibold">Shape and dimensions</h2>
        <form onSubmit={event => {
          event.preventDefault();
          if (!locked && dirty && geometry.bytes) save.mutate();
        }}>
          <fieldset disabled={locked} className="space-y-3">
            {level==='beginner'&&<p className="text-sm">Choose a shape and enter its real size. The preview changes as you edit. Use Parts to add another shape.</p>}
            <p className="text-xs leading-5">Changing units keeps the same physical size. Dimensions apply to the selected part.</p>
            <label className="block">Display units<Select value={unit} onChange={e=>update({...state,unit:e.target.value as Unit})}>
              {Object.keys(factors).map(u=><option key={u}>{u}</option>)}</Select></label>
            <label className="block">Selected part<Select value={part.id} onChange={e=>select(e.target.value)}>
              {list.map((p,i)=><option value={p.id} key={p.id}>{i+1} · {p.group?p.group+' / ':''}{p.name}</option>)}</Select></label>
            <label className="block text-sm">Shape<Select aria-label="Shape" value={profile} onChange={event =>patch({profile:event.target.value as ModelPart['profile']})}>
              <option value="rectangle">Box</option><option value="circle">Cylinder</option><option value="triangle">Triangular prism</option>
            </Select></label>
            {dimensions.filter(key=>profile!=='circle'||key!=='depth').map(key=>{
              const label=key==='width'&&profile==='circle'?'Diameter':key.charAt(0).toUpperCase()+key.slice(1);
              return <label className="block text-sm" key={key}>{label} ({unit})
                <Input required type="number" step="any" value={display(part[key],unit)} onChange={e=>patch({[key]:Number((+e.target.value*factors[unit]).toPrecision(12))})}/></label>;
            })}
            <details open={level!=='beginner'}><summary>Parts and materials</summary>
              <label>Part name<Input value={part.name} maxLength={60} onChange={e=>patch({name:e.target.value})}/></label>
              <label>Material<Input value={part.material??''} maxLength={100} onChange={e=>patch({material:e.target.value})}/></label>
              <label>Group<Input value={part.group??''} maxLength={60} onChange={e=>patch({group:e.target.value})}/></label>
              <label>Intended tolerance (include units)<Input value={part.tolerance??''} maxLength={80} onChange={e=>patch({tolerance:e.target.value})}/></label>
              <label>Drawing note<Input value={part.note??''} maxLength={240} onChange={e=>patch({note:e.target.value})}/></label>
              <div className="flex flex-wrap gap-2">
                <Button type="button" disabled={list.length>=32} onClick={()=>add(false)}>Add part</Button>
                <Button type="button" disabled={list.length>=32} onClick={()=>add(true)}>Duplicate part</Button>
                <Button type="button" disabled={list.length===1} onClick={()=>update({...state,list:list.filter(p=>p!==part)})}>Remove part</Button>
              </div>
            </details>
            <details open={level==='advanced'}><summary>Position and rotation</summary>
              {(['x','y','z','rotation'] as const).map(k=><label key={k}>{k==='rotation'?'Rotation (°)':k.toUpperCase()+' ('+unit+')'}
                <Input type="number" step="any" value={k==='rotation'?part.rotation:display(part[k],unit)}
                  onChange={e=>patch({[k]:Number((+e.target.value*(k==='rotation'?1:factors[unit])).toPrecision(12))})}/></label>)}
              {list.filter(p=>p!==part).map(p=><p key={p.id} className="text-xs">Origin distance to {p.name} · {display(Math.hypot(p.x-part.x,p.y-part.y,p.z-part.z),unit)} {unit}</p>)}
              <p className="text-xs">Rotate around the part origin on the Z axis, then translate.</p>
            </details>
            <div className="flex flex-wrap gap-2"><Button variant="secondary" type="button" disabled={!undo.length} onClick={()=>{forward([...redo,state]);setState(undo[undo.length-1]);back(undo.slice(0,-1));}}>Undo</Button>
            <Button type="button" disabled={!redo.length} onClick={()=>{back([...undo,state]);setState(redo[redo.length-1]);forward(redo.slice(0,-1));}}>Redo</Button></div>
            <label className="block text-sm">What changed? (optional)<Input value={summary} maxLength={200} onChange={event => setSummary(event.target.value)} /></label>
            <Button type="submit" disabled={!dirty || !geometry.bytes}>Save a version</Button>
          </fieldset>
        </form>
        {(geometry.problem || save.error || restore.error) && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{geometry.problem || save.error?.message || restore.error?.message}</p>}
      </Card>
    </div>
    <details className="rounded border p-3 text-sm" open={level==='advanced'}>
      <summary>Parts list · {list.length} model objects</summary>
      <p>One row per drawn object. Check materials, quantities and fit independently.</p>
      {list.map(p=><p key={p.id} className="break-words">{p.group||'Ungrouped'} / {p.name} · {p.material||'No material recorded'} · {display(p.width,unit)} × {display(p.profile==='circle'?p.width:p.depth,unit)} × {display(p.height,unit)} {unit}</p>)}
      {parts.length>0&&<h3 className="mt-2 font-semibold">Journey bill of materials · recorded separately</h3>}
      {parts.map(record=>{
        const q=record.data.quote as JourneyPartQuote|undefined;
        const quantity=Number(record.data.quantity);
        return <p key={record.id}>{record.label} · {quantity} {q&&<>{q.unit} · {q.supplierName} · estimated {formatMoney(materialLineCost(quantity,q.unitPrice),q.currency)}</>}</p>;
      })}
    </details>
    <Card className="space-y-2 p-4">
      <h2 className="font-semibold">Materializr</h2>
      <p className="text-sm">Open the .mzr file in Materializr to edit a sketch for each part. Extrude each sketch by the height in its name. For the assembled mesh, use Download STL in version history.</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="secondary" disabled={busy || dirty || !geometry.bytes}
          onClick={() => download(new Blob([materializrProject(saved.source)], { type: 'application/octet-stream' }),
            exportFilename(`${document.title} v${document.headRevision}`, 'mzr'))}>
          Export Materializr sketches
        </Button>
        <a href="https://github.com/materializr-cad/materializr/releases/latest" target="_blank" rel="noopener noreferrer"
          className="text-sm text-blue-700 underline dark:text-blue-300">Get Materializr</a>
        {document.projectId && <Link className="text-sm text-blue-700 underline dark:text-blue-300"
          to={projectHref(`/designs?project=${document.projectId}&view=inspect`)}>Inspect an STL locally</Link>}
      </div>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">{dirty ? 'Save a version before exporting.' : `Exports all parts from version ${document.headRevision} in millimetres.`} Changes in Materializr stay on your device.</p>
    </Card>
    {document.productId && <Card className="space-y-2 p-4">
      <h2 className="font-semibold">Product STL</h2>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">Product STL transfers are disabled pending security review. Saved model versions are retained.</p>
      <Button variant="secondary" disabled>Add version to product STL history</Button>
    </Card>}
    <Card className="space-y-3 p-4">
      <h2 className="font-semibold">Version history</h2>
      {history.isLoading && <p role="status">Loading versions…</p>}
      {history.error && <p role="alert">{history.error.message}</p>}
      {history.data?.map(version => <div key={version.revision} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-zinc-200 pt-2 text-sm dark:border-zinc-800">
        <span>Version {version.revision}{version.summary ? ` · ${version.summary}` : ''}</span>
        <a href={`/api${path}/revisions/${version.revision}/stl`} className="text-blue-700 underline dark:text-blue-300">Download STL</a>
        {!locked && version.revision !== document.headRevision && <Button variant="secondary" size="sm" onClick={() => {
          if (window.confirm(`Restore version ${version.revision} as a new version?`)) restore.mutate(version.revision);
        }}>Restore version {version.revision}</Button>}
      </div>)}
    </Card>
  </div>;
}
