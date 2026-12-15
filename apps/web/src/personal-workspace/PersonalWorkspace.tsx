import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, FolderClosed, Plus } from 'lucide-react';
import { ADAPTIVE_CATEGORIES, ADAPTIVE_CATEGORY_LABELS, inferAdaptiveCategory, type AdaptiveCategory, type PersonalProject } from '@sv/shared';
import { api, ApiError, patch } from '../api/client';
import { useSession } from '../api/hooks';
import { useProjectJourney } from '../api/projectJourney';
import { stageTitles } from '../components/journey/stepLabels';
import { Button, Card, cx, Input, Modal, ProgressBar, Spinner, Textarea, useConfirm } from '../components/ui';
import { personalProjectKey, personalProjectsKey, personalProjectsPath, projectPath, resumePath, usePersonalProjects } from './context';

const primary = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#16598d] px-4 py-2 text-sm font-semibold text-white hover:bg-[#124c79] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500';
const secondary = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800';

export function PersonalWorkspacePage() {
  const { workspace, demo, user } = useSession();
  const data = usePersonalProjects();
  const [limit, setLimit] = useState(12);
  const { hash } = useLocation();
  if (workspace.mode !== 'solo' || demo) return <Navigate to="/dashboard" replace />;
  const active = data.data?.filter(project => !project.archivedAt) ?? [];
  const archived = data.data?.filter(project => project.archivedAt) ?? [];
  return <div className="mx-auto max-w-6xl space-y-8 px-4 py-7 sm:px-8 sm:py-10">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">My Workspace</h1>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">Welcome, {user.name.split(' ')[0]}.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link to="/projects/new" className={primary}><Plus className="size-4" aria-hidden="true" /> Create new product</Link>
        {active.length > 0 && <a href="#my-projects" className={secondary}>Continue project</a>}
      </div>
    </header>
    {data.isLoading && <Spinner label="Loading your projects" />}
    {data.isError && <div role="alert" className="space-y-2 text-sm">
      <p>We couldn’t load your projects.</p>
      <Button variant="secondary" onClick={() => void data.refetch()}>Try again</Button>
    </div>}
    {data.isSuccess && active.length === 0 && <Card className="space-y-2 p-6 sm:p-9">
      <FolderClosed aria-hidden="true" className="mb-4 size-7 text-blue-700 dark:text-blue-300" />
      <h2 className="text-lg font-semibold">What would you like to build?</h2>
      <p className="max-w-md text-sm leading-6 text-zinc-600 dark:text-zinc-400">Describe your idea and Solution Velocity will set up a development journey for it.</p>
    </Card>}
    {active.length > 0 && <section id="my-projects" className="space-y-4">
      <h2 className="text-xl font-semibold">My Projects</h2>
      <p className="text-sm text-zinc-600 dark:text-zinc-300">{active.length} active · Continue where you left off, or open Project settings to manage a product.</p>
      <div className="grid gap-4 md:grid-cols-2">
        {active.slice(0, limit).map(project => <ProjectCard key={project.id} project={project} />)}
      </div>
      {active.length > limit && <Button variant="secondary" onClick={() => setLimit(value => value + 12)}>Show more projects</Button>}
    </section>}
    {archived.length > 0 && <details id="archived" className="space-y-3" open={hash === '#archived' || undefined}>
      <summary className="cursor-pointer font-semibold">Archived projects ({archived.length})</summary>
      <div className="grid gap-4 md:grid-cols-2">{archived.map(project => <ProjectCard key={project.id} project={project} />)}</div>
    </details>}
  </div>;
}

function ProjectCard({ project }: { project: PersonalProject }) {
  const { workspace, user } = useSession();
  const journey = useProjectJourney(project.archivedAt ? null : project.id);
  const [editing, setEditing] = useState(false);
  const cache = useQueryClient();
  const confirm = useConfirm();
  const mutation = useMutation({
    mutationFn: (data: { name?: string; description?: string; archived?: boolean }) =>
      patch<PersonalProject>(`${personalProjectsPath}/${project.id}`, data),
    onSuccess: async updated => {
      setEditing(false);
      cache.setQueryData(personalProjectKey(workspace.id, user.id, updated.id), updated);
      await Promise.all([cache.invalidateQueries({ queryKey: personalProjectsKey(workspace.id, user.id) }),
        cache.invalidateQueries({ queryKey: ['projects'] }), cache.invalidateQueries({ queryKey: ['workspace-data'] }),
        cache.invalidateQueries({ queryKey: ['assistant-conversations', workspace.id] })]);
    }
  });
  const summary = journey.data?.summary;
  const stage = journey.data?.stages.find(item => item.id === summary?.nextAction?.stageId)
    ?? journey.data?.stages.find(item => item.state === 'active');
  const editable = workspace.role !== 'member';
  return <Card className="flex min-w-0 flex-col gap-4 p-5">
    <div className="flex items-start gap-3">
      <FolderClosed aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-blue-700 dark:text-blue-300" />
      <div className="min-w-0">
        <h3 className="break-words font-semibold">{project.name}</h3>
        {!project.archivedAt && <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          {stage ? stageTitles[stage.name] ?? stage.name : summary?.percent === 100 ? 'Journey complete' : 'Journey'}
        </p>}
      </div>
    </div>
    {!project.archivedAt && <>
      {summary && <div className="space-y-1">
        <div className="flex items-center justify-between gap-3 text-xs text-zinc-600 dark:text-zinc-400">
          <span>Journey progress</span><span className="font-semibold tabular-nums">{summary.percent}%</span>
        </div>
        <ProgressBar value={summary.percent} ariaLabel={`${summary.percent}% of the Journey complete`} />
      </div>}
      {summary?.nextAction && <p className="break-words text-sm"><span className="font-medium">Next step</span> · {summary.nextAction.title}</p>}
      {journey.isError && <p className="text-sm text-zinc-600 dark:text-zinc-400">Progress is temporarily unavailable. <button className="underline" onClick={() => void journey.refetch()}>Retry</button></p>}
      <p className="text-xs text-zinc-600 dark:text-zinc-400">{project.resume ? 'Last opened' : 'Created'} {new Date(project.resume?.accessedAt ?? project.createdAt).toLocaleDateString()}</p>
      <div className="mt-auto flex flex-wrap items-center gap-2">
        <Link to={resumePath(project)} className={secondary} aria-label={`Continue ${project.name}`}>Continue <ArrowRight className="size-4" aria-hidden="true" /></Link>
        <span className="text-sm text-zinc-600 dark:text-zinc-400">Opens {project.resume?.destination === 'design' ? 'Design Studio' : project.resume?.destination === 'orbit' ? 'Orbit' : 'Journey'}</span>
      </div>
    </>}
    {editable && <details>
      <summary className="cursor-pointer text-sm text-zinc-700 dark:text-zinc-300">Project settings</summary>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>Edit details</Button>
        <Button size="sm" variant="secondary" loading={mutation.isPending} onClick={async () => {
          if (project.archivedAt || await confirm({ title: `Archive ${project.name}?`, body: 'Your Journey, designs and chats will be available when you restore this project.', confirmLabel: 'Archive project' })) {
            mutation.mutate({ archived: !project.archivedAt });
          }
        }}>{project.archivedAt ? 'Restore project' : 'Archive project'}</Button>
        {project.productId && <Link className="inline-flex min-h-8 items-center px-2 text-sm text-blue-700 underline dark:text-blue-300" to={`/products/${project.productId}`}>Product costs and materials</Link>}
      </div>
    </details>}
    {mutation.isError && !editing && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{mutation.error.message}</p>}
    {editing && <EditProject project={project} error={mutation.error?.message} pending={mutation.isPending}
      onClose={() => { setEditing(false); mutation.reset(); }} onSave={values => mutation.mutate(values)} />}
  </Card>;
}

function EditProject({ project, error, pending, onClose, onSave }: { project: PersonalProject; error?: string; pending: boolean; onClose: () => void; onSave: (values: { name: string; description: string }) => void }) {
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  return <Modal title="Edit project details" onClose={onClose}>
    <form className="space-y-4" onSubmit={event => { event.preventDefault(); if (name.trim() && !pending) onSave({ name: name.trim(), description }); }}>
      <label className="block text-sm font-semibold">Project name<Input className="mt-1" value={name} maxLength={120} required onChange={event => setName(event.target.value)} /></label>
      <label className="block text-sm font-semibold">Description<Textarea className="mt-1" value={description} maxLength={2000} onChange={event => setDescription(event.target.value)} /></label>
      {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
      <Button loading={pending} type="submit">Save changes</Button>
    </form>
  </Modal>;
}

type Draft = { category?: AdaptiveCategory; idea: string; requestId?: string };

function readDraft(key: string): Draft {
  try {
    const draft = JSON.parse(localStorage.getItem(key) ?? '{}');
    if (typeof draft.idea === 'string') return { category: ADAPTIVE_CATEGORIES.find(c => c === draft.category), idea: draft.idea.slice(0, 2000), requestId: typeof draft.requestId === 'string' ? draft.requestId : undefined };
  } catch { /* Storage may be blocked. */ }
  return { idea: '' };
}

export function NewPersonalProjectPage() {
  const me = useSession();
  if (me.workspace.mode !== 'solo' || me.demo) return <Navigate to="/?create=1" replace />;
  return <NewPersonalProject key={`${me.workspace.id}:${me.user.id}`} storageKey={`sv-idea:${me.workspace.id}:${me.user.id}`} />;
}

function NewPersonalProject({ storageKey }: { storageKey: string }) {
  const [draft, setDraft] = useState(() => readDraft(storageKey));
  const inferred = inferAdaptiveCategory(draft.idea);
  const [interrupted] = useState(() => Boolean(draft.requestId));
  const [working, setWorking] = useState(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const { workspace, user } = useSession();
  const cache = useQueryClient();
  const navigate = useNavigate();
  function remember(next: Draft) {
    setDraft(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* The current page still holds the draft. */ }
  }
  const create = useMutation({
    mutationFn: (next: Draft) => api<PersonalProject>('POST', personalProjectsPath, next, AbortSignal.timeout(45_000)),
    onSuccess: project => {
      try { localStorage.removeItem(storageKey); } catch { /* Storage may be blocked. */ }
      cache.setQueryData(personalProjectKey(workspace.id, user.id, project.id), project);
      void cache.invalidateQueries({ queryKey: personalProjectsKey(workspace.id, user.id) });
      void cache.invalidateQueries({ queryKey: ['projects'] });
      if (mounted.current) navigate(projectPath(project.id, 'journey'), { replace: true, state: { createdProject: project.id } });
    },
    onSettled: () => setWorking(false)
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    if (working || create.isPending || !draft.idea.trim()) return;
    const next = { ...draft, requestId: draft.requestId ?? crypto.randomUUID() };
    setWorking(true);
    remember(next);
    create.mutate(next);
  }
  return <div className="mx-auto max-w-3xl px-4 py-7 sm:px-8 sm:py-11">
    <Link className="text-sm text-blue-700 hover:underline dark:text-blue-300" to="/workspace">My Workspace</Link>
    <h1 className="mt-5 text-3xl font-semibold tracking-tight">Create new product</h1>
    <form className="mt-7 space-y-4" onSubmit={submit}>
      <label htmlFor="personal-project-idea" className="block text-lg font-semibold">What do you want to build?</label>
      <p id="personal-project-hint" className="text-sm leading-6 text-zinc-600 dark:text-zinc-400">Describe who will use it and what problem it solves. Check the suggested product type or choose your own. We'll use it to plan your Journey.</p>
      <Textarea id="personal-project-idea" aria-describedby="personal-project-hint" rows={5} required maxLength={2000} disabled={working}
        value={draft.idea} readOnly={Boolean(draft.requestId)} onChange={event => remember({ ...draft, idea: event.target.value })}
        placeholder="I want to build a reusable smart water bottle that reminds people to stay hydrated and tracks their daily water consumption." />
      <p className="text-right text-xs tabular-nums">{draft.idea.length} / 2,000 characters</p>
      {draft.idea.trim() && <label className="block text-sm">
        {draft.category ? 'Your product type' : inferred ? 'Suggested product type' : 'What will people use or receive?'}
        <select aria-label="Product type" className="mt-1 block w-full rounded-lg border bg-transparent p-2"
          disabled={working || Boolean(draft.requestId)} value={draft.category ?? ''}
          onChange={event => remember({ ...draft, category: ADAPTIVE_CATEGORIES.find(c => c === event.target.value) })}>
          <option value="">{inferred ? 'Suggested · ' + ADAPTIVE_CATEGORY_LABELS[inferred] : 'Unsure · Explore the concept first'}</option>
          {ADAPTIVE_CATEGORIES.map(c => <option key={c} value={c}>{ADAPTIVE_CATEGORY_LABELS[c]}</option>)}
        </select>
      </label>}
      {interrupted && draft.requestId && !working && !create.isError && <p className="text-sm">Your idea is saved. Continue the previous creation request.</p>}
      {create.isError && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{create.error.message} Your idea is saved here.</p>}
      {create.error instanceof ApiError && [400, 409].includes(create.error.status) && <Button variant="secondary" onClick={() => {
        remember({ idea: draft.idea });
        create.reset();
      }}>Edit idea</Button>}
      {working && <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">Understanding your idea and preparing your development journey…</p>}
      <Button type="submit" disabled={!draft.idea.trim()} loading={working}>{draft.requestId && !working ? 'Continue creating product' : 'Create product'}</Button>
    </form>
  </div>;
}
