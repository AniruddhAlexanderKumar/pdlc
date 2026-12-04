import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { Bot, History, MessageSquarePlus, Search, Send } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Project } from '@sv/shared';
import { del, get, patch, post } from '../api/client';
import { useSession } from '../api/hooks';
import { WorkspaceWalkthrough, useWalkthrough } from '../components/journey/WorkspaceWalkthrough';
import { designUrl } from '../components/journey/StepWork';
import { recordsPath, useJourneyRecords } from '../api/journeyRecords';
import { useProjectJourney } from '../api/projectJourney';
import { getSelectedProjectId, setSelectedProjectId } from '../lib/projectContext';
import { Button, Input, Select, Spinner, Textarea, useConfirm } from '../components/ui';

type Conversation={id:string;title:string;project_id:string|null;project_name:string|null;project_key:string|null};
type Source={type:'project'|'issue'|'help';title:string;url:string};
type Message={id:string;role:'user'|'assistant';content:string;sources:Source[];created_at:string};
type Action={id:string;kind:'create_project'|'create_issue'|'update_issue_status'|'update_issue_priority'|'workspace_batch';payload:{changes?:string[];name?:string;key?:string;projectName?:string;summary?:string;issueKey?:string;previousStatus?:string;nextStatus?:string;previousPriority?:string;nextPriority?:string};status:string;result:{url:string;label:string;applied?:boolean;history?:{action:string;at:string}[]}|null};
type ConversationData={conversation:Conversation;messages:Message[];actions:Action[]};
type Usage={enabled:boolean;providers?:string[];remainingTokens:number;unit:string;isAdmin?:boolean;dailyMessagesUsed?:number;dailyMessageLimit?:number|null;history:{provider:string;model:string;charged_tokens:number|null;status:string;created_at:string}[]};

export function AssistantPage(){
 const me=useSession();
 // Changing workspace remounts the stateful component so no conversation or draft follows the user.
 return <AssistantWorkspace key={`${me.user.id}:${me.workspace.id}`} />;
}
function AssistantWorkspace(){
 const me=useSession(),qc=useQueryClient(),confirm=useConfirm();
 const [params,setParams]=useSearchParams();
 const [showHistory,setShowHistory]=useState(false);
 const guide = useWalkthrough();
 const thread = useRef<HTMLDivElement>(null);
 const composer = useRef<HTMLTextAreaElement>(null);
 const [designId,setDesignId]=useState(() => params.get('design'));
 const [activityId,setActivityId]=useState(() => params.get('step'));
 const [downloadError,setDownloadError]=useState('');
 const [id,setId]=useState<string|null>(null),[projectId,setProjectId]=useState(()=>params.get('project')??getSelectedProjectId(me.workspace.id)??''),[search,setSearch]=useState(''),[draft,setDraft]=useState(()=>params.get('prompt')??''),[error,setError]=useState('');
 // Adopt deep-linked project/prompt once, then clean the URL so reloads do not replay them.
 useEffect(() => {
   if (!params.has('project') && !params.has('prompt') && !params.has('step') && !params.has('design')) return;
   setParams(current => {
     const next = new URLSearchParams(current);
     next.delete('project');
     next.delete('prompt');
     next.delete('step');
     next.delete('design');
     return next;
   }, {replace:true});
 }, [params,setParams]);
 const chooseProject=(nextId:string)=>{setProjectId(nextId);setActivityId(null);setDesignId(null);if(nextId)setSelectedProjectId(me.workspace.id,nextId);};
 const conversations=useQuery({queryKey:['assistant-conversations',me.workspace.id,search],queryFn:()=>get<Conversation[]>(`/assistant/conversations?q=${encodeURIComponent(search)}`),enabled:!me.demo});
 const projects=useQuery({queryKey:['projects'],queryFn:()=>get<Project[]>('/projects'),enabled:!me.demo});
 const selected=useQuery({queryKey:['assistant-conversation',me.workspace.id,id],queryFn:()=>get<ConversationData>(`/assistant/conversations/${id}`),enabled:!!id&&!me.demo});
 const usage=useQuery({queryKey:['assistant-usage',me.workspace.id],queryFn:()=>get<Usage>('/assistant/usage'),enabled:!me.demo});
 const refresh=(cid?:string)=>{qc.invalidateQueries({queryKey:['assistant-conversations',me.workspace.id]});qc.invalidateQueries({queryKey:['assistant-usage',me.workspace.id]});if(cid)qc.invalidateQueries({queryKey:['assistant-conversation',me.workspace.id,cid]});};
 const send = useMutation({
   mutationFn: async (text: string) => {
     const target = id ?? (await post<Conversation>('/assistant/conversations', { projectId: projectId || null })).id;
     if (!id && projectId) setSelectedProjectId(me.workspace.id, projectId);
     try {
       await post(`/assistant/conversations/${target}/messages`, {
         content: text, activityId: activityId ?? undefined, designId: designId ?? undefined
       });
       return target;
     } finally {
       setId(target);
     }
   },
   onSuccess: async (target, text) => {
     setDraft(current => current.trim() === text ? '' : current);
     setError('');
     const queryKey = ['assistant-conversation', me.workspace.id, target];
     await qc.cancelQueries({ queryKey });
     await qc.invalidateQueries({ queryKey });
     refresh();
     guide.advance(2);
   },
   onError: (error: Error) => { setError(error.message); refresh(id ?? undefined); }
 });
 const refreshWorkspace = () => {
   for (const key of ['projects', 'project-issues', 'project-journey', 'journey-records', 'app-layout', 'design', 'design-revisions']) {
     void qc.invalidateQueries({ queryKey: [key] });
   }
 };
 const action = useMutation({
   mutationFn: ({actionId,kind}: {actionId:string;kind:'confirm'|'cancel'|'undo'|'redo'}) =>
     post(`/assistant/actions/${actionId}/${kind === 'undo' || kind === 'redo' ? 'history/' : ''}${kind}`),
   onSuccess: () => { setError(''); refresh(id ?? undefined); refreshWorkspace(); },
   onError: (failure: Error) => setError(failure.message)
 });
 const rename=async(c:Conversation)=>{const title=window.prompt('Rename conversation',c.title)?.trim();if(!title||title===c.title)return;try{await patch(`/assistant/conversations/${c.id}`,{title});refresh(c.id);}catch(e){setError((e as Error).message);}};
 const remove=async(c:Conversation)=>{if(!await confirm({title:'Delete conversation?',body:'Its messages will be deleted. Completed action audit records remain.',confirmLabel:'Delete',danger:true}))return;try{await del(`/assistant/conversations/${c.id}`);if(id===c.id)setId(null);refresh();}catch(e){setError((e as Error).message);}};
 const clear=async()=>{if(!id||!await confirm({title:'Clear this conversation?',body:'Messages will be deleted and pending actions cancelled. Completed action audit records remain.',confirmLabel:'Clear messages',danger:true}))return;try{await del(`/assistant/conversations/${id}/messages`);refresh(id);}catch(e){setError((e as Error).message);}};
 const submit=(e:FormEvent)=>{e.preventDefault();const text=draft.trim();if(text&&!send.isPending){setError('');send.mutate(text);}};
 const keyDown=(e:KeyboardEvent<HTMLTextAreaElement>)=>{
   if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();e.currentTarget.form?.requestSubmit();}
 };
 useEffect(() => {
   if (thread.current) thread.current.scrollTop = thread.current.scrollHeight;
 }, [selected.data?.messages.length, send.isPending, id]);
 const newChat=()=>{setId(null);setActivityId(null);setDesignId(null);setShowHistory(false);setProjectId(getSelectedProjectId(me.workspace.id) ?? '');setDraft('');setError('');composer.current?.focus();};
 const active=selected.data?.conversation;
 // Journey context for the active project: the assistant answers from this.
 const journeyProjectId=(active?.project_id??(!id?projectId:''))||null;
 const journey=useProjectJourney(journeyProjectId);
 const designRecords = useJourneyRecords(designId ? journeyProjectId : null);
 const focusedDesign = designRecords.data?.designs.find(design => design.id === designId);
 const focusedActivity = journey.data?.stages.flatMap(stage => stage.activities).find(activity => activity.id === activityId);
 const fillDraft = (prompt: string) => {
   setDraft(prompt);
   document.getElementById('assistant-message')?.focus();
 };
 function saveDraft(content: string) {
   setDownloadError('');
   try {
     const url = URL.createObjectURL(new Blob([content], { type: 'text/markdown' }));
     const link = document.createElement('a');
     link.href = url;
     link.download = 'journey-draft.md';
     link.click();
     window.setTimeout(() => URL.revokeObjectURL(url), 1000);
   } catch {
     setDownloadError('Could not download the draft. You can select and copy the text.');
   }
 }
 if(me.demo)return <div className="mx-auto max-w-3xl p-6"><h1 className="text-2xl font-semibold">AI Assistant</h1><p className="mt-4 text-sm text-zinc-600 dark:text-zinc-400">The assistant is not available in temporary demo workspaces. Sign in to use your own workspace.</p><Link to="/help" className="mt-4 inline-block text-sm font-semibold text-blue-700 dark:text-blue-400">Browse Help Centre</Link></div>;
 const suggestion = designId ? 'Summarise this design' : activityId ? 'What do I need to do for this step?'
   : journeyProjectId ? 'What should I work on next?' : 'How do I create a project?';
 return <div className="mx-auto max-w-4xl space-y-3 p-3 sm:p-5">
  <WorkspaceWalkthrough guide={guide} surface="assistant" projectId={journeyProjectId ?? undefined} />
  <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900" aria-label="Chat with AI Assistant">
   <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-3 py-3 sm:px-5 dark:border-zinc-800">
    <div className="flex min-w-0 items-center gap-2.5">
     <span className="grid size-9 shrink-0 place-items-center rounded-full bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300"><Bot className="size-5" aria-hidden="true" /></span>
     <h1 className="text-lg font-semibold sm:text-xl">AI Assistant</h1>
    </div>
    <div className="flex flex-wrap gap-1">
     <Button size="sm" variant="ghost" icon={<History className="size-4" aria-hidden="true" />} aria-expanded={showHistory} aria-controls="assistant-history" onClick={()=>setShowHistory(open=>!open)}>Chats</Button>
     <Button size="sm" variant="secondary" icon={<MessageSquarePlus className="size-4" aria-hidden="true" />} onClick={newChat} disabled={send.isPending || action.isPending}>New chat</Button>
    </div>
   </header>
   <aside className="border-b border-zinc-200 px-4 dark:border-zinc-800" hidden={!showHistory} aria-label="Conversation history">
   <div id="assistant-history" className="py-2">
   <label className="relative mt-4 block"><Search className="absolute left-3 top-3 h-4 w-4 text-zinc-400"/><Input aria-label="Search conversations" placeholder="Search conversations" className="pl-9" value={search} onChange={e=>setSearch(e.target.value)}/></label>
   <p className="mt-5 text-xs font-semibold uppercase tracking-wider text-zinc-500">Recent conversations</p>
   {conversations.isError&&<p role="alert" className="mt-2 text-sm text-rose-700">Could not load conversations.</p>}
   <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto md:max-h-[60vh]">{conversations.data?.map(c=><li key={c.id} className={`rounded-lg border p-2 ${id===c.id?'border-blue-300 bg-blue-50 dark:border-blue-800 dark:bg-blue-950':'border-transparent'}`}><button disabled={send.isPending} onClick={()=>{setId(c.id);setActivityId(null);setDesignId(null);setError('');setShowHistory(false);}} className="w-full truncate text-left text-sm font-medium" title={c.title}>{c.title}</button><p className="truncate text-xs text-zinc-500">{c.project_name??'Workspace context'}</p><div className="mt-1 flex gap-3 text-xs"><button disabled={send.isPending || action.isPending} className="text-blue-700 hover:underline dark:text-blue-400 disabled:opacity-50" onClick={()=>rename(c)}>Rename</button><button disabled={send.isPending || action.isPending} className="text-rose-700 hover:underline dark:text-rose-400 disabled:opacity-50" onClick={()=>remove(c)}>Delete</button></div></li>)}</ul>
   </div>
  </aside>
   <div className="border-b border-zinc-200 px-4 py-2 text-sm dark:border-zinc-800">
    <details className="group">
     <summary className="cursor-pointer font-medium text-zinc-700 dark:text-zinc-200">
      {active?.project_name ?? (!id ? projects.data?.find(p=>p.id===projectId)?.name : null) ?? 'General chat'} <span className="ml-2 text-xs font-normal text-zinc-500">Chat details</span>
     </summary>
     <div className="space-y-2 py-2">
     {!id && <label className="block max-w-xs text-sm">Which project? (optional)
      <Select className="mt-1" value={projectId} onChange={e=>chooseProject(e.target.value)}>
       <option value="">No project selected</option>
       {projects.data?.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
      </Select>
     </label>}
     {id && <Button size="sm" variant="ghost" onClick={clear} disabled={send.isPending || action.isPending}>Clear conversation</Button>}
    <p className="mt-3 text-xs leading-5 text-zinc-500">An AI service may receive your question and information from your workspace. Keep passwords and sensitive information out of chat. Conversations are private to your account within this workspace.</p>
    <p className="mt-1 text-xs text-zinc-500">{usage.isError?'Usage unavailable':usage.data?`${usage.data.isAdmin?'Admin account (unlimited messages)':usage.data.dailyMessageLimit!=null?`${usage.data.dailyMessagesUsed??0} / ${usage.data.dailyMessageLimit} daily messages used`:''} · ${usage.data.enabled?'AI replies available':'Saved project answers only'}`:'Loading usage…'} · Quick Journey summaries use saved project data.</p>
    {usage.data?.providers?.length ? <p className="mt-1 text-xs text-zinc-500">AI providers in order: {usage.data.providers.join(' → ')}. Requests may be sent to a fallback provider if an earlier provider is unavailable.</p>:null}
    {usage.data?.history.length ? <details className="mt-2 text-xs text-zinc-500"><summary className="cursor-pointer">Recent AI usage</summary><ul className="mt-1 space-y-1">{usage.data.history.map((u,i)=><li key={i}>{u.model} · {u.status} · {u.charged_tokens??'reserved'} tokens · {new Date(u.created_at).toLocaleString()}</li>)}</ul></details>:null}
    {journeyProjectId && <details className="text-sm">
      <summary className="cursor-pointer font-semibold">Project documents and drafts</summary>
      <div className="mt-2 flex flex-wrap items-center gap-2">
      <a href={`/api${recordsPath(journeyProjectId)}/brief`} download className="mr-2 inline-flex min-h-9 items-center font-semibold text-blue-700 underline dark:text-blue-300">Download project brief</a>
      <Button size="sm" variant="secondary" disabled={send.isPending} onClick={() => fillDraft('Suggest a Journey task for ')}>Draft a task</Button>
      <Button size="sm" variant="secondary" disabled={send.isPending} onClick={() => fillDraft('Draft a checkable requirement for ')}>Draft a requirement</Button>
      <Button size="sm" variant="secondary" disabled={send.isPending} onClick={() => fillDraft('Draft a document about ')}>Draft a document</Button>
      <Button size="sm" variant="secondary" disabled={send.isPending} onClick={() => fillDraft('What would change in my Journey if ')}>Explore a change</Button>
      </div>
    </details>}
     </div>
    </details>
    {focusedActivity && journeyProjectId && <Link
      className="mt-3 inline-block text-sm font-medium text-blue-700 underline dark:text-blue-300"
      to={`/?project=${journeyProjectId}&step=${focusedActivity.id}`}
    >Back to {focusedActivity.title}</Link>}
    {focusedDesign && journeyProjectId && <Link className="mt-3 block w-fit text-sm font-medium text-blue-700 underline dark:text-blue-300"
      to={designUrl(focusedDesign.kind, focusedDesign.id, journeyProjectId, focusedActivity?.id ?? focusedDesign.activityId ?? undefined)}>
      Back to {focusedDesign.label} · version {focusedDesign.revision}
    </Link>}
    {journeyProjectId && !focusedDesign && <Link className="mt-3 block w-fit text-sm font-medium text-blue-700 underline dark:text-blue-300"
      to={`/designs?project=${journeyProjectId}${focusedActivity ? `&step=${focusedActivity.id}` : ''}`}>Open project designs</Link>}
   </div>
   <div ref={thread} className="flex h-[47dvh] min-h-52 flex-col gap-4 overflow-y-auto bg-zinc-50/80 p-4 sm:p-5 dark:bg-zinc-950/50" role="log" aria-label="Messages">
    {!id && <div className="max-w-[88%] self-start rounded-2xl rounded-tl-sm border border-zinc-200 bg-white p-4 text-sm leading-6 dark:border-zinc-800 dark:bg-zinc-900">
     <p>Hi! Ask about your project or tell me what you want to change.</p>
     <details className="mt-2 text-sm">
       <summary className="cursor-pointer font-medium text-blue-700 dark:text-blue-300">See examples of changes</summary>
       <div className="mt-2 flex flex-wrap gap-2">
         {(journeyProjectId ? ['Rename this project to "Pilot build"', 'Create a task called "Check dimensions"', 'Set Journey guidance to concise']
           : ['Use compact navigation', 'Create a project called "Pilot build" with key PILOT']).map(prompt =>
           <button key={prompt} type="button" onClick={() => fillDraft(prompt)}
             className="rounded-full border border-blue-200 px-3 py-1 text-left text-blue-700 dark:border-blue-900 dark:text-blue-300">{prompt}</button>)}
       </div>
     </details>
     <button type="button" className="mt-2 rounded-full border border-blue-200 px-3 py-1 text-left font-medium text-blue-700 hover:bg-blue-50 dark:border-blue-900 dark:text-blue-300 dark:hover:bg-blue-950"
      onClick={()=>send.mutate(suggestion)} disabled={send.isPending}>{suggestion}</button>
     {activityId && <details className="mt-2 text-sm">
       <summary className="cursor-pointer text-blue-700 dark:text-blue-300">More ways to get help with this step</summary>
       <div className="mt-2 flex flex-wrap gap-2">
         {['Show me an example', 'Review my saved work', 'Simplify this step', 'Suggest an alternative', 'I am stuck'].map(prompt =>
           <button key={prompt} type="button" disabled={send.isPending} onClick={() => fillDraft(prompt)}
             className="rounded-full border border-blue-200 px-3 py-1 text-blue-700 dark:border-blue-900 dark:text-blue-300">{prompt}</button>)}
       </div>
     </details>}
    </div>}
    {selected.isLoading&&id&&<Spinner label="Loading conversation"/>}{selected.isError&&<p role="alert" className="text-sm text-rose-700">Could not load this conversation.</p>}
    {selected.data?.messages.map(m=><article key={m.id} className={`min-w-0 max-w-[90%] sm:max-w-[82%] ${m.role==='user'?'self-end':'self-start'}`}><p className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">{m.role==='user'?'You':'Assistant'}</p><div className={`min-w-0 overflow-x-auto whitespace-pre-wrap break-words rounded-xl px-4 py-3 text-sm leading-6 ${m.role==='user'?'rounded-br-sm bg-blue-100 text-blue-950 dark:bg-blue-900 dark:text-blue-50':'rounded-bl-sm border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900'}`}><ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={{a:({children})=><span>{children}</span>,img:()=>null,pre:({children})=><pre className="overflow-x-auto rounded bg-zinc-200 p-3 text-xs dark:bg-zinc-950">{children}</pre>,table:({children})=><table className="my-2 border-collapse text-left">{children}</table>,td:({children})=><td className="border px-2 py-1">{children}</td>,th:({children})=><th className="border px-2 py-1">{children}</th>}}>{m.content}</ReactMarkdown></div>{m.sources.length>0&&<div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs"><span className="text-zinc-500">Sources:</span>{m.sources.map((s,i)=><Link key={i} to={s.url} className="text-blue-700 underline dark:text-blue-400">{s.title}</Link>)}</div>}{m.role === 'assistant' && m.content.includes('*AI-generated guidance.') && <div className="mt-2 flex flex-wrap items-center gap-3">
      <Button size="sm" variant="secondary" onClick={() => saveDraft(m.content)}>Download draft</Button>
      {journeyProjectId && <Link className="text-sm font-medium text-blue-700 underline dark:text-blue-300"
        to={`/?project=${journeyProjectId}${activityId ? `&step=${activityId}` : ''}`}
        state={{ journeyDraft: { projectId: journeyProjectId, activityId, content: m.content.split('\n\n---\n*AI-generated guidance.')[0] } }}>
        Review as Journey update
      </Link>}
    </div>}</article>)}
    {downloadError && <p role="alert" className="text-sm text-rose-700">{downloadError}</p>}
    {selected.data?.actions.map(a => a.kind === 'workspace_batch' ? <section key={a.id} className="rounded-xl border border-blue-200 bg-white p-4 text-sm dark:border-blue-800 dark:bg-zinc-900">
      <h2 className="font-semibold">{a.result?.label ?? (a.status === 'cancelled' ? 'Changes cancelled' : 'Review workspace changes')}</h2>
      <ul className="mt-2 list-disc space-y-1 break-words pl-5">{a.payload.changes?.map((change, index) => <li key={index}>{change}</li>)}</ul>
      <div className="mt-3 flex flex-wrap gap-2">
        {a.status === 'pending' && <>
          <Button size="sm" disabled={action.isPending} onClick={() => action.mutate({actionId:a.id,kind:'confirm'})}>Apply changes</Button>
          <Button size="sm" variant="secondary" disabled={action.isPending} onClick={() => action.mutate({actionId:a.id,kind:'cancel'})}>Cancel</Button>
        </>}
        {a.result && <>
          <Button size="sm" variant="secondary" disabled={action.isPending} onClick={() => action.mutate({actionId:a.id,kind:a.result?.applied ? 'undo' : 'redo'})}>{a.result.applied ? 'Undo batch' : 'Redo batch'}</Button>
          <Link to={a.result.url} className="self-center font-medium text-blue-700 underline dark:text-blue-300">View workspace</Link>
        </>}
      </div>
    </section> : <div key={a.id} className="max-w-3xl rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm dark:border-amber-800 dark:bg-amber-950"><p className="font-semibold">{a.kind==='create_project'?'Create project':a.kind==='create_issue'?'Create task':a.kind==='update_issue_status'?'Change task status':'Change task priority'} · {a.status}</p><p className="mt-1">{a.kind==='create_project'?`${a.payload.name} · Key: ${a.payload.key}`:a.kind==='create_issue'?`${a.payload.summary} · ${a.payload.projectName}`:`${a.payload.issueKey} · ${a.payload.summary} · ${a.kind==='update_issue_status'?a.payload.previousStatus:a.payload.previousPriority} → ${a.kind==='update_issue_status'?a.payload.nextStatus:a.payload.nextPriority}`}</p>{a.status==='pending'&&<div className="mt-3 flex flex-wrap gap-2"><Button size="sm" disabled={action.isPending} onClick={()=>action.mutate({actionId:a.id,kind:'confirm'})}>{a.kind==='update_issue_status'||a.kind==='update_issue_priority'?'Confirm change':'Confirm and create'}</Button><Button size="sm" variant="secondary" disabled={action.isPending} onClick={()=>action.mutate({actionId:a.id,kind:'cancel'})}>Cancel</Button></div>}{a.result&&<Link to={a.result.url} className="mt-2 inline-block font-semibold text-blue-700 underline dark:text-blue-400">{a.result.label}</Link>}</div>)}
    {send.isPending && <>
      {send.variables && selected.data?.messages.at(-1)?.content !== send.variables &&
        <p className="max-w-[90%] self-end whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-blue-100 px-4 py-3 text-sm text-blue-950 dark:bg-blue-900 dark:text-blue-50">{send.variables}</p>}
      <p role="status" className="self-start rounded-full bg-white px-3 py-1 text-sm text-zinc-500 dark:bg-zinc-900">Assistant is replying…</p>
    </>}{error&&<p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950 dark:text-rose-300">{error}</p>}
   </div>
   <form onSubmit={submit} className="border-t border-zinc-200 p-3 sm:p-4 dark:border-zinc-800">
    <div className="flex items-end gap-2">
     <label htmlFor="assistant-message" className="sr-only">Message AI Assistant</label>
     <Textarea ref={composer} id="assistant-message" rows={1} maxLength={200000} value={draft} onChange={e=>setDraft(e.target.value)} onKeyDown={keyDown}
      className="min-h-11 min-w-0 flex-1 rounded-xl" placeholder="Type a message…" />
     <Button type="submit" className="min-h-11 shrink-0" icon={<Send className="size-4" aria-hidden="true" />} disabled={!draft.trim()||send.isPending}>Send</Button>
    </div>
    <p className="mt-2 text-xs leading-5 text-zinc-500">Check replies before using them. Avoid sharing passwords or sensitive information.</p>
   </form>
  </section>
 </div>;
}
