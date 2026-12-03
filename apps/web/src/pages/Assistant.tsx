import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { Bot, MessageSquarePlus, Search, Send, Trash2 } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Project } from '@sv/shared';
import { del, get, patch, post } from '../api/client';
import { useSession } from '../api/hooks';
import { designUrl } from '../components/journey/StepWork';
import { recordsPath, useJourneyRecords } from '../api/journeyRecords';
import { useProjectJourney } from '../api/projectJourney';
import { getSelectedProjectId, setSelectedProjectId } from '../lib/projectContext';
import { Button, Input, Select, Spinner, Textarea, useConfirm } from '../components/ui';

type Conversation={id:string;title:string;project_id:string|null;project_name:string|null;project_key:string|null};
type Source={type:'project'|'issue'|'help';title:string;url:string};
type Message={id:string;role:'user'|'assistant';content:string;sources:Source[];created_at:string};
type Action={id:string;kind:'create_project'|'create_issue'|'update_issue_status'|'update_issue_priority';payload:{name?:string;key?:string;projectName?:string;summary?:string;issueKey?:string;previousStatus?:string;nextStatus?:string;previousPriority?:string;nextPriority?:string};status:string;result:{url:string;label:string}|null};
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
 const send=useMutation({mutationFn:async(text:string)=>{let target=id;if(!target){const c=await post<Conversation>('/assistant/conversations',{projectId:projectId||null});target=c.id;setId(target);if(projectId)setSelectedProjectId(me.workspace.id,projectId);}await post(`/assistant/conversations/${target}/messages`,{content:text,activityId:activityId??undefined,designId:designId??undefined});return target;},onSuccess:(target)=>{setDraft('');setError('');refresh(target);},onError:(e:Error)=>{setError(e.message);refresh(id??undefined);}});
 const action=useMutation({mutationFn:({actionId,kind}:{actionId:string;kind:'confirm'|'cancel'})=>post(`/assistant/actions/${actionId}/${kind}`),onSuccess:()=>{setError('');refresh(id??undefined);qc.invalidateQueries({queryKey:['assistant-conversation',me.workspace.id]});qc.invalidateQueries({queryKey:['projects']});qc.invalidateQueries({queryKey:['project-issues']});},onError:(e:Error)=>setError(e.message)});
 const rename=async(c:Conversation)=>{const title=window.prompt('Rename conversation',c.title)?.trim();if(!title||title===c.title)return;try{await patch(`/assistant/conversations/${c.id}`,{title});refresh(c.id);}catch(e){setError((e as Error).message);}};
 const remove=async(c:Conversation)=>{if(!await confirm({title:'Delete conversation?',body:'Its messages will be deleted. Completed action audit records remain.',confirmLabel:'Delete',danger:true}))return;try{await del(`/assistant/conversations/${c.id}`);if(id===c.id)setId(null);refresh();}catch(e){setError((e as Error).message);}};
 const clear=async()=>{if(!id||!await confirm({title:'Clear this conversation?',body:'Messages will be deleted and pending actions cancelled. Completed action audit records remain.',confirmLabel:'Clear messages',danger:true}))return;try{await del(`/assistant/conversations/${id}/messages`);refresh(id);}catch(e){setError((e as Error).message);}};
 const submit=(e:FormEvent)=>{e.preventDefault();const text=draft.trim();if(text&&!send.isPending){setError('');send.mutate(text);}};
 const keyDown=(e:KeyboardEvent<HTMLTextAreaElement>)=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();if(draft.trim()&&!send.isPending)send.mutate(draft.trim());}};
 const newChat=()=>{setId(null);setActivityId(null);setDesignId(null);setShowHistory(false);setProjectId(getSelectedProjectId(me.workspace.id) ?? '');setDraft('');setError('');};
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
 const suggestions=designId ? ['Summarise this design', 'What should I check before approving this design?', 'What evidence is still needed for this design?']
   : activityId
   ? ['What do I need to do for this step?', 'Why does this step matter?', 'Draft a requirement for this step', 'Draft a document to help me with this step']
   : journeyProjectId ? ['Summarise this journey','What should I work on next?','Show blockers and pending approvals','What am I missing?']:['Show my projects','How do I create a project?',me.workspace.role==='member'?'How do I manage project issues?':'How do I invite collaborators?','Explain requirements management','How does Solution Velocity work?'];
 return <div className="mx-auto grid max-w-7xl gap-0 p-3 md:grid-cols-[260px_minmax(0,1fr)] md:p-6">
  <aside className="min-w-0 rounded-t-xl border border-zinc-200 bg-white p-4 md:rounded-l-xl md:rounded-tr-none dark:border-zinc-800 dark:bg-zinc-900" aria-label="Conversation history">
   <Button className="w-full" variant="secondary" icon={<MessageSquarePlus className="h-4 w-4"/>} onClick={newChat} disabled={send.isPending}>New Chat</Button>
   <button type="button" aria-expanded={showHistory} aria-controls="assistant-history" onClick={()=>setShowHistory(open=>!open)} className="mt-2 min-h-10 w-full rounded-lg px-3 text-sm font-medium text-blue-700 hover:bg-blue-50 md:hidden dark:text-blue-300 dark:hover:bg-blue-950">{showHistory?'Hide conversations':'Show conversations'}</button>
   <div id="assistant-history" className={showHistory ? 'block' : 'hidden md:block'}>
   <label className="relative mt-4 block"><Search className="absolute left-3 top-3 h-4 w-4 text-zinc-400"/><Input aria-label="Search conversations" placeholder="Search conversations" className="pl-9" value={search} onChange={e=>setSearch(e.target.value)}/></label>
   <p className="mt-5 text-xs font-semibold uppercase tracking-wider text-zinc-500">Recent conversations</p>
   {conversations.isError&&<p role="alert" className="mt-2 text-sm text-rose-700">Could not load conversations.</p>}
   <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto md:max-h-[60vh]">{conversations.data?.map(c=><li key={c.id} className={`rounded-lg border p-2 ${id===c.id?'border-blue-300 bg-blue-50 dark:border-blue-800 dark:bg-blue-950':'border-transparent'}`}><button disabled={send.isPending} onClick={()=>{setId(c.id);setActivityId(null);setDesignId(null);setError('');setShowHistory(false);}} className="w-full truncate text-left text-sm font-medium" title={c.title}>{c.title}</button><p className="truncate text-xs text-zinc-500">{c.project_name??'Workspace context'}</p><div className="mt-1 flex gap-3 text-xs"><button disabled={send.isPending || action.isPending} className="text-blue-700 hover:underline dark:text-blue-400 disabled:opacity-50" onClick={()=>rename(c)}>Rename</button><button disabled={send.isPending || action.isPending} className="text-rose-700 hover:underline dark:text-rose-400 disabled:opacity-50" onClick={()=>remove(c)}>Delete</button></div></li>)}</ul>
   </div>
  </aside>
  <section className="min-w-0 rounded-b-xl border border-t-0 border-zinc-200 bg-white md:rounded-r-xl md:rounded-bl-none md:border-l-0 md:border-t dark:border-zinc-800 dark:bg-zinc-900">
   <header className="border-b border-zinc-200 p-5 dark:border-zinc-800"><div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-semibold">AI Assistant</h1><p className="mt-1 text-sm text-zinc-500">Explore your workspace and get help. Verify AI-generated suggestions.</p></div>{id&&<Button size="sm" variant="secondary" icon={<Trash2 className="h-4 w-4"/>} onClick={clear} disabled={send.isPending}>Clear conversation</Button>}</div>
    <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400"><span className="rounded bg-zinc-100 px-2 py-1 dark:bg-zinc-800">Workspace: {me.workspace.name}</span><span className="rounded bg-zinc-100 px-2 py-1 dark:bg-zinc-800">Role: {me.workspace.role}</span><span className="rounded bg-zinc-100 px-2 py-1 dark:bg-zinc-800">Project: {active?.project_name??(projectId?projects.data?.find(p=>p.id===projectId)?.name:'None')}</span>{journeyProjectId&&<span className="rounded bg-blue-100 px-2 py-1 font-medium text-blue-800 dark:bg-blue-950 dark:text-blue-200">{journey.data?`Journey: ${journey.data.journey.templateLabel} · ${journey.data.summary.percent}%${journey.data.summary.nextAction?` · next: ${journey.data.summary.nextAction.title}`:''}`:'Loading journey…'}</span>}</div>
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
    <p className="mt-3 text-xs leading-5 text-zinc-500">Your question and workspace context may be sent to the configured AI provider. Avoid passwords and sensitive information. Your conversations are private to your account within this workspace.</p>
    <p className="mt-1 text-xs text-zinc-500">{usage.isError?'Usage unavailable':usage.data?`${usage.data.isAdmin?'Admin account (unlimited messages)':usage.data.dailyMessageLimit!=null?`${usage.data.dailyMessagesUsed??0} / ${usage.data.dailyMessageLimit} daily messages used`:''} · ${usage.data.enabled?'AI provider configured':'AI generation not configured'}`:'Loading usage…'} · Quick Journey summaries use saved project data.</p>
    {usage.data?.providers?.length ? <p className="mt-1 text-xs text-zinc-500">AI providers in order: {usage.data.providers.join(' → ')}. Requests may be sent to a fallback provider if an earlier provider is unavailable.</p>:null}
    {usage.data?.history.length ? <details className="mt-2 text-xs text-zinc-500"><summary className="cursor-pointer">Recent AI usage</summary><ul className="mt-1 space-y-1">{usage.data.history.map((u,i)=><li key={i}>{u.model} · {u.status} · {u.charged_tokens??'reserved'} tokens · {new Date(u.created_at).toLocaleString()}</li>)}</ul></details>:null}
   </header>
   <div className="min-h-[320px] space-y-5 p-5" aria-live="polite">
    {!id&&<div className="mx-auto max-w-2xl pt-3"><Bot className="h-7 w-7 text-blue-700 dark:text-blue-400"/><h2 className="mt-3 text-lg font-semibold">What would you like to work on?</h2><p className="mt-1 text-sm text-zinc-500">Choose a project for scoped context, or start with a workspace question. Project context cannot be changed within a conversation.</p><label className="mt-4 block max-w-sm text-sm font-medium">Project context (optional)<Select className="mt-1" value={projectId} onChange={e=>chooseProject(e.target.value)}><option value="">No project selected</option>{projects.data?.map(p=><option key={p.id} value={p.id}>{p.key} · {p.name}</option>)}</Select></label><div className="mt-5 grid gap-2 sm:grid-cols-2">{suggestions.map(s=><button key={s} className="rounded-lg border border-zinc-200 p-3 text-left text-sm hover:border-blue-400 dark:border-zinc-700" onClick={()=>send.mutate(s)} disabled={send.isPending}>{s}</button>)}</div></div>}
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
    {selected.isLoading&&id&&<Spinner label="Loading conversation"/>}{selected.isError&&<p role="alert" className="text-sm text-rose-700">Could not load this conversation.</p>}
    {selected.data?.messages.map(m=><article key={m.id} className={`max-w-3xl ${m.role==='user'?'ml-auto':'mr-auto'}`}><p className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">{m.role==='user'?'You':'Assistant'}</p><div className={`min-w-0 overflow-x-auto whitespace-pre-wrap break-words rounded-xl px-4 py-3 text-sm leading-6 ${m.role==='user'?'bg-blue-50 dark:bg-blue-950':'bg-zinc-50 dark:bg-zinc-800/60'}`}><ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={{a:({children})=><span>{children}</span>,img:()=>null,pre:({children})=><pre className="overflow-x-auto rounded bg-zinc-200 p-3 text-xs dark:bg-zinc-950">{children}</pre>,table:({children})=><table className="my-2 border-collapse text-left">{children}</table>,td:({children})=><td className="border px-2 py-1">{children}</td>,th:({children})=><th className="border px-2 py-1">{children}</th>}}>{m.content}</ReactMarkdown></div>{m.sources.length>0&&<div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs"><span className="text-zinc-500">Sources:</span>{m.sources.map((s,i)=><Link key={i} to={s.url} className="text-blue-700 underline dark:text-blue-400">{s.title}</Link>)}</div>}{m.role === 'assistant' && m.content.includes('*AI-generated guidance.') && <div className="mt-2 flex flex-wrap items-center gap-3">
      <Button size="sm" variant="secondary" onClick={() => saveDraft(m.content)}>Download draft</Button>
      {journeyProjectId && <Link className="text-sm font-medium text-blue-700 underline dark:text-blue-300"
        to={`/?project=${journeyProjectId}${activityId ? `&step=${activityId}` : ''}`}
        state={{ journeyDraft: { projectId: journeyProjectId, activityId, content: m.content.split('\n\n---\n*AI-generated guidance.')[0] } }}>
        Review as Journey update
      </Link>}
    </div>}</article>)}
    {downloadError && <p role="alert" className="text-sm text-rose-700">{downloadError}</p>}
    {selected.data?.actions.map(a=><div key={a.id} className="max-w-3xl rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm dark:border-amber-800 dark:bg-amber-950"><p className="font-semibold">{a.kind==='create_project'?'Create project':a.kind==='create_issue'?'Create task':a.kind==='update_issue_status'?'Change task status':'Change task priority'} · {a.status}</p><p className="mt-1">{a.kind==='create_project'?`${a.payload.name} · Key: ${a.payload.key}`:a.kind==='create_issue'?`${a.payload.summary} · ${a.payload.projectName}`:`${a.payload.issueKey} · ${a.payload.summary} · ${a.kind==='update_issue_status'?a.payload.previousStatus:a.payload.previousPriority} → ${a.kind==='update_issue_status'?a.payload.nextStatus:a.payload.nextPriority}`}</p>{a.status==='pending'&&<div className="mt-3 flex flex-wrap gap-2"><Button size="sm" disabled={action.isPending} onClick={()=>action.mutate({actionId:a.id,kind:'confirm'})}>{a.kind==='update_issue_status'||a.kind==='update_issue_priority'?'Confirm change':'Confirm and create'}</Button><Button size="sm" variant="secondary" disabled={action.isPending} onClick={()=>action.mutate({actionId:a.id,kind:'cancel'})}>Cancel</Button></div>}{a.result&&<Link to={a.result.url} className="mt-2 inline-block font-semibold text-blue-700 underline dark:text-blue-400">{a.result.label}</Link>}</div>)}
    {send.isPending&&<p role="status" className="text-sm text-zinc-500">Working on your request…</p>}{error&&<p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950 dark:text-rose-300">{error}</p>}
   </div>
   <form onSubmit={submit} className="border-t border-zinc-200 p-4 dark:border-zinc-800"><label htmlFor="assistant-message" className="sr-only">Message AI Assistant</label><Textarea id="assistant-message" rows={3} maxLength={200000} value={draft} onChange={e=>setDraft(e.target.value)} onKeyDown={keyDown} placeholder="Ask a question or propose an action…"/><div className="mt-2 flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-zinc-500">Enter to send · Shift+Enter for a new line · Attachments unavailable</p><Button type="submit" icon={<Send className="h-4 w-4"/>} disabled={!draft.trim()||send.isPending} loading={send.isPending}>Send</Button></div></form>
  </section>
 </div>;
}
