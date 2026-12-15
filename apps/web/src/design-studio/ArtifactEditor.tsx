import {useDesignLevel} from './Level';
import {useEffect,useRef,useState} from 'react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {Link,useBlocker} from 'react-router';
import type {DesignDetail, DesignRevision, ExternalRevision, DiagramSource} from '@sv/shared';
import {get,post,put} from '../api/client';
import {useSession} from '../api/hooks';
import {journeyKeys} from '../api/projectJourney';
import {recordsKey} from '../api/journeyRecords';
import {useProjectHref} from '../personal-workspace/context';
import {Button,Card,Input,Textarea} from '../components/ui';
import {ImportSource} from './ImportSource';
import {StlViewer,parseStl} from '../cad/StlViewer';
import {Wireframes} from './Wireframes';
import {exportDraft} from './export';

export function ExternalSummary({value,path}:{value:ExternalRevision;path:string}) {
  const [preview,setPreview]=useState<ArrayBuffer>();
  const [error,setError]=useState('');
  return <div className="space-y-2 break-words rounded-lg bg-slate-100 p-4 text-sm dark:bg-zinc-800">
    <strong>{value.tool || 'External design'} · {value.version || 'Waiting for the first revision'} {value.subsystem}</strong>
    <p>{value.description}</p>
    {value.issues && <p>Open issues · {value.issues}</p>}
    {value.url && <a className="block underline" href={value.url} rel="noopener noreferrer" target="_blank">Open external reference · {new URL(value.url).hostname} ↗</a>}
    {value.file ? <>
      <a className="block underline" href={'/api'+path+'/original'} download>Download original · {value.file.name} ({value.file.bytes} bytes)</a>
      <p className="break-all text-xs">SHA-256 · {value.file.sha256}</p>
      {value.file.bytes<=5242880&&/\.stl$/i.test(value.file.name)&&<Button type="button" onClick={async()=>{
        try{
          const response=await fetch('/api'+path+'/original');
          if(!response.ok)throw Error();
          const bytes=await response.arrayBuffer();
          const mesh=parseStl(bytes);
          if(!mesh.triangleCount||!mesh.positions.every(Number.isFinite)||!mesh.normals.every(Number.isFinite)||
            !mesh.bounds.size.every(Number.isFinite)||!mesh.bounds.size.some(n=>n>0))throw Error();
          setPreview(bytes);
        }catch{setError('Cannot display this STL. The original is still available.');}
      }}>Inspect saved STL</Button>}
      {error&&<p role="alert">{error}</p>}
      {preview&&<><p>Mesh preview · assumes millimetres</p><StlViewer bytes={preview} inspect autoRotate={false}/></>}
      <p>Attachment only. Inspect in a trusted viewer. Contents and engineering accuracy are unverified.</p>
    </> : <p>Reference only. A link alone cannot complete a design step.</p>}
  </div>;
}

export function ArtifactEditor({initial}:{initial:DesignDetail}) {
  const [saved,setSaved]=useState(initial);
  const doc=saved.document;
  const {level}=useDesignLevel(doc.projectId);
  const path='/designs/'+doc.id;
  const qc=useQueryClient();
  const href=useProjectHref();
  const me=useSession();
  const [source,setSource]=useState(saved.source);
  const [file,setFile]=useState<File>();
  const [summary,setSummary]=useState('');
  const [problem,setProblem]=useState('');
  const pick=useRef<HTMLInputElement>(null);
  const ext=source.external;
  const dirty=source!==saved.source || !!file || !!summary;
  const key=['sv-design',me.workspace.id,me.user.id,doc.projectId,doc.id].join(':');
  const [recovery,setRecovery]=useState<{source:DiagramSource;summary:string;version:number}|null>(()=>{
    try{return JSON.parse(sessionStorage.getItem(key)??'null');}catch{return null;}
  });
  const history=useQuery({queryKey:['design-revisions',me.workspace.id,doc.id],queryFn:()=>get<DesignRevision[]>(path+'/revisions')});
  const save=useMutation({
    mutationFn:async(restore?:number)=>{
      const expectedRevision=doc.headRevision;
      if(restore)return post<DesignDetail>(path+'/revisions/'+restore+'/restore',{expectedRevision});
      if(!ext)return put<DesignDetail>(path,{expectedRevision,source,summary:summary||'Updated screens'});
      if(file && file.size>10485760)throw Error('Maximum file size is 10 MiB.');
      const {file:original,...fields}=ext;
      const metadata={...fields,summary,expectedRevision,name:file?.name??''};
      const response=await fetch('/api'+path+'/external',{method:'POST',headers:{'Content-Type':'application/octet-stream',
        'X-Design-Metadata':encodeURIComponent(JSON.stringify(metadata))},body:file??new Blob()});
      const result=await response.json();
      if(!response.ok)throw Error(result.error??'Could not save revision');
      return result as DesignDetail;
    },
    onSuccess:next=>{
      setSaved(next);setSource(next.source);setSummary('');setFile(undefined);
      if(pick.current)pick.current.value='';
      try{sessionStorage.removeItem(key);}catch{/* unavailable */}
      void history.refetch();
      for(const queryKey of [['project-trace',doc.projectId],['studio-review'],recordsKey(doc.projectId!),journeyKeys.project(doc.projectId!),['design',me.workspace.id,doc.id]])
        void qc.invalidateQueries({queryKey});
    }
  });
  useEffect(()=>{
    if(!dirty || recovery || !doc.canEdit)return;
    try {sessionStorage.setItem(key,JSON.stringify({source,summary,version:doc.headRevision}));}
    catch {setProblem('Local recovery unavailable. Save or export before leaving.');}
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);
    const timer=!ext&&!save.isPending&&!save.isError?setTimeout(()=>save.mutate(undefined),2200):undefined;
    return ()=>{window.removeEventListener('beforeunload',warn);clearTimeout(timer);};
  },[source,summary,dirty,recovery,save.isPending,save.isError]);
  const blocker=useBlocker(({currentLocation,nextLocation})=>(dirty||save.isPending)&&currentLocation.pathname!==nextLocation.pathname);
  useEffect(()=>{
    if(blocker.state!=='blocked')return;
    if(!save.isPending&&confirm('Leave with unsaved work? Re-select any local file when you return.')) blocker.proceed();
    else blocker.reset();
  },[blocker,save.isPending]);
  const locked=!doc.canEdit||save.isPending||!!recovery;
  const fields={tool:'External tool',version:'External version',subsystem:'Subsystem (optional)',url:'HTTPS reference (optional)',description:'Design description',issues:'Open issues (optional)'};
  return <div className="mx-auto max-w-6xl space-y-4 p-4">
    <h1 className="text-2xl font-semibold">{doc.title}</h1>
    <p role="status" className="text-sm font-medium">Version {doc.headRevision} · {save.isPending?'Saving…':save.isError?'Save paused':dirty?'Unsaved changes':'Saved'}</p>
    {problem&&<p role="alert">{problem}</p>}
    {save.isError&&<p role="alert">{save.error.message} Your draft remains here. Check saved versions before retrying.</p>}
    {recovery&&<Card className="space-y-2 p-4">
      <p>Local draft from version {recovery.version}. Re-select any original file after recovery.</p>
      {recovery.version===doc.headRevision?<Button onClick={()=>{setSource(recovery.source);setSummary(recovery.summary);setRecovery(null);}}>Recover draft</Button>:
        <Button onClick={()=>exportDraft(recovery.source,doc.title)}>Download conflicting draft</Button>}
      <Button variant="secondary" onClick={()=>{sessionStorage.removeItem(key);setRecovery(null);}}>Discard local draft</Button>
    </Card>}
    {saved.source.external&&<ExternalSummary key={doc.headRevision} value={saved.source.external} path={path+'/revisions/'+doc.headRevision}/>}
    {!ext&&<ImportSource id={doc.id} disabled={locked||dirty} apply={setSource}/>}
    <form onSubmit={event=>{event.preventDefault();if(!locked&&dirty)save.mutate(undefined);}}>
      <fieldset disabled={locked} className="min-w-0 space-y-3">
        {ext?<div className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2">
          <div className="col-span-full space-y-1">
            <h2 className="font-semibold">External design revision</h2>
            <p className="text-sm">Edit the original in your design app. SV keeps the revisions you add here. Changes in that app won’t sync automatically.</p>
            <p className="text-sm">Enter the tool, version and a description of at least 15 characters. Add a change summary of at least 3 characters below.</p>
          </div>
          {(Object.keys(fields) as (keyof typeof fields)[]).map(k=><label key={k} className="text-sm">{fields[k]}
            <Input value={ext[k]} required={['tool','version','description'].includes(k)} minLength={k==='description'?15:1}
              maxLength={{tool:80,version:80,subsystem:100,url:1200,description:600,issues:400}[k]}
              onChange={e=>setSource({...source,external:{...ext,[k]:e.target.value}})}/></label>)}
          <label className="col-span-full text-sm">Original file · up to 10 MiB
            <input ref={pick} className="block max-w-full py-2" type="file" onChange={e=>setFile(e.target.files?.[0])}/></label>
          <p className="col-span-full text-sm">Upload a new file or save a reference only. For interface evidence use PDF, PNG, JPEG or static SVG. Physical and mechanical designs accept PDF, STL, OBJ, GLB, glTF, STEP, IGES or DXF. CSV and JSON are documentation only. Use a simple filename.</p>
        </div>:<Wireframes level={level} source={source} change={setSource} disabled={locked}/>}
        <label className="block text-sm">What changed?<Input value={summary} required={!!ext} minLength={ext?3:0} maxLength={200} onChange={e=>setSummary(e.target.value)}/></label>
        <Button type="submit" disabled={!dirty}>{ext?'Add new revision':'Save screens'}</Button>
      </fieldset>
    </form>
    {dirty&&<Button variant="secondary" onClick={()=>exportDraft(source,doc.title)}>Download draft JSON</Button>}
    <h2 className="font-semibold">Version history</h2>
    {history.isLoading && <p role="status">Loading versions…</p>}
    {history.isError && <p role="alert">Couldn’t load versions. <button className="underline" onClick={() => void history.refetch()}>Retry</button></p>}
    {history.data?.map(v=><div className="flex flex-wrap items-center gap-3 border-t py-3 text-sm [overflow-wrap:anywhere]" key={v.revision}>
      <Link className="underline" to={href(path+'/review?version='+v.revision)}>Review version {v.revision}</Link>
      <span>{v.summary} · {v.authorName} · {new Date(v.createdAt).toLocaleString()}</span>
      {v.revision!==doc.headRevision&&doc.canEdit&&<Button size="sm" disabled={locked||dirty} onClick={()=>{
        if(confirm('Restore this content as a new revision?'))save.mutate(v.revision);
      }}>Restore version {v.revision}</Button>}
    </div>)}
  </div>;
}

export function ReviewActions({path,current}:{path:string;current:boolean}){
  const [reason,setReason]=useState('');
  const me=useSession();
  const events=useQuery({queryKey:['decisions',me.workspace.id,path],queryFn:()=>get<{action:string;reason:string;actor:string}[]>(path+'/events')});
  const save=useMutation({mutationFn:(action:string)=>post(path+'/events',{action,reason}),onSuccess:()=>{setReason('');void events.refetch();}});
  const last=events.data?.[0];
  const labels: Record<string, string> = {
    submit: 'submitted for review', approve: 'approved', changes: 'changes requested', resolve: 'resolution recorded'
  };
  const actions=!last||last.action==='resolve'?{submit:'Submit for review'}:last.action==='changes'?{resolve:'Record resolution'}:
    last.action==='submit'&&me.workspace.role!=='member'&&last.actor!==me.user.id?{approve:'Approve revision',changes:'Request changes'}:{};
  return <details className="space-y-2 text-sm"><summary>Design review · {events.isLoading ? 'Loading…' : events.isError ? 'Status unavailable' : last ? labels[last.action] ?? last.action : 'No decision'}</summary>
    <p>Only an independent administrator can decide. Journey approvals remain separate.</p>
    {!current && <p>This is an earlier version. Open the latest version to take action.</p>}
    {current&&events.isSuccess&&Object.keys(actions).length>0&&<>
      <p className="text-xs">Explain your request or decision in at least 3 characters.</p>
      <Textarea aria-label="Review reason" maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/>
      {Object.entries(actions).map(([key,label])=><Button key={key} disabled={save.isPending||reason.trim().length<3} onClick={()=>save.mutate(key)}>{label}</Button>)}
    </>}
    {(save.error||events.error)&&<p role="alert">{(save.error??events.error)?.message}</p>}
    {events.data?.map((e,i)=><p key={i} className="break-words border-t py-2"><strong>{labels[e.action] ?? e.action}</strong> · {e.reason}</p>)}
  </details>;
}
