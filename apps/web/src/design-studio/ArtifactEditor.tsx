import {useDesignLevel} from './Level';
import {useEffect,useRef,useState} from 'react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {Link,useBlocker} from 'react-router';
import type {DesignDetail, DesignRevision, ExternalRevision, DiagramSource} from '@sv/shared';
import {ORIGINAL_FILE_WARNING,ORIGINAL_FILE_SHARE_ACK} from '@sv/shared';
import {StlViewer,parseStl} from '../cad/StlViewer';
import {get,post,put} from '../api/client';
import {useSession} from '../api/hooks';
import {journeyKeys} from '../api/projectJourney';
import {recordsKey} from '../api/journeyRecords';
import {useProjectHref} from '../personal-workspace/context';
import {Button,Card,Input,Textarea} from '../components/ui';
import {ImportSource} from './ImportSource';

import {Wireframes} from './Wireframes';
import {exportDraft} from './export';

export function ExternalSummary({value,path}:{value:ExternalRevision;path:string}) {
  const [notice,setNotice]=useState('');
  const [preview,setPreview]=useState<ArrayBuffer>();
  const [shareOpen,setShareOpen]=useState(false);
  const [shareAck,setShareAck]=useState(false);
  const [shareBusy,setShareBusy]=useState(false);
  const download=async()=>{
    setNotice('');
    const res=await fetch('/api'+path+'/original');
    if(res.status===403){
      const body=await res.json().catch(()=>({}) as {code?:string});
      setNotice(body.code==='share_confirmation_required'
        ?'The original uploader has not confirmed sharing this file with project members yet. Ask them to use “Share original with project members”.'
        :'You cannot download this file.');
      return;
    }
    if(!res.ok){setNotice('Download failed. Try again.');return;}
    const blob=await res.blob();
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=url;a.download=value.file?.name??'original';a.click();
    URL.revokeObjectURL(url);
    setNotice('Downloaded. This file has not been antivirus-certified — scan it with your own tools before opening.');
  };
  const share=async()=>{
    setShareBusy(true);setNotice('');
    try{
      const res=await fetch('/api'+path+'/file-share-ack',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({acknowledgement:ORIGINAL_FILE_SHARE_ACK})});
      const body=await res.json().catch(()=>({}) as {error?:string});
      if(!res.ok)throw Error(body.error??'Could not confirm sharing.');
      setShareOpen(false);setShareAck(false);
      setNotice('Original file shared with project members under your acknowledgement.');
    }catch(e){setNotice(e instanceof Error?e.message:'Could not confirm sharing.');}
    finally{setShareBusy(false);}
  };
  return <div className="space-y-2 break-all rounded-lg border p-4 text-sm">
    <strong>{value.tool} · {value.version} {value.subsystem}</strong>
    <p>{value.description}</p><p>{value.issues}</p>
    {value.file&&<>
      <p className="font-medium">{value.file.name} ({value.file.bytes} bytes) · SHA-256 {value.file.sha256}</p>
      <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{ORIGINAL_FILE_WARNING}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={()=>void download()}>Download original</Button>
        {value.file.bytes<=5242880&&/\.stl$/i.test(value.file.name)&&<Button size="sm" variant="secondary" onClick={async()=>{
          setNotice('');
          try{
            const response=await fetch('/api'+path+'/original');
            if(!response.ok)throw Error();
            const bytes=await response.arrayBuffer();
            const mesh=parseStl(bytes);
            if(!mesh.triangleCount||!mesh.positions.every(Number.isFinite)||!mesh.normals.every(Number.isFinite)||
              !mesh.bounds.size.every(Number.isFinite)||!mesh.bounds.size.some(n=>n>0))throw Error();
            setPreview(bytes);
          }catch{setNotice('Cannot display this STL. The original is still available.');}
        }}>Inspect saved STL</Button>}
        {!shareAck&&<Button size="sm" variant="secondary" onClick={()=>setShareOpen(v=>!v)}>Share original with project members</Button>}
      </div>
      {preview&&<><p className="text-xs">Mesh preview · assumes millimetres. Contents and engineering accuracy are unverified.</p><StlViewer bytes={preview} inspect autoRotate={false}/></>}
      {shareOpen&&<div className="space-y-2 rounded-lg border border-rose-300 bg-rose-50 p-3 dark:border-rose-900 dark:bg-rose-950/30">
        <p className="font-medium text-rose-900 dark:text-rose-200">Share an unscanned file?</p>
        <label className="flex cursor-pointer items-start gap-2 text-xs leading-5 text-rose-900 dark:text-rose-200">
          <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-rose-600" checked={shareAck} onChange={e=>setShareAck(e.target.checked)}/>
          <span>{ORIGINAL_FILE_SHARE_ACK}</span>
        </label>
        <div className="flex gap-2">
          <Button size="sm" disabled={!shareAck||shareBusy} loading={shareBusy} onClick={()=>void share()}>Confirm and share</Button>
          <Button size="sm" variant="secondary" onClick={()=>{setShareOpen(false);setShareAck(false);}}>Cancel</Button>
        </div>
      </div>}
    </>}
    {notice&&<p role="status" className="text-xs">{notice}</p>}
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
          <p className="col-span-full text-sm">Accepted originals: PDF, PNG, JPEG, static SVG (interface evidence) and, for physical designs, STL, OBJ, GLB, glTF, STEP, IGES or DXF — plus CSV and JSON as documentation. Executables, scripts, archives and HTML are rejected. Use a simple filename.</p>
          <p className="col-span-full rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{ORIGINAL_FILE_WARNING}</p>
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
