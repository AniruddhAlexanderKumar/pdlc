import {DesignLevelBar,useDesignLevel} from '../design-studio/Level';
import {studioKits} from '@sv/shared';
import {studioAdvice} from '@sv/shared';
import { ProjectTrace } from '../components/journey/ProjectTrace';
import { Box, Network, PencilRuler } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useBlocker, useNavigate, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DesignDetail, DesignKind, ModelSource, DiagramSource, Project } from '@sv/shared';
import { get, post } from '../api/client';
import { journeyKeys, useProjectJourney } from '../api/projectJourney';
import { recordsKey, useJourneyRecords, type ProjectDesign } from '../api/journeyRecords';
import { designUrl, StepFiles } from '../components/journey/StepWork';
import { stepLabel } from '../components/journey/stepLabels';
import { useProjectParam } from '../lib/useProjectParam';
import { useSession } from '../api/hooks';
import { Button, Card, Input, Select, Spinner, cx } from '../components/ui';
import { useCadDocuments } from './CadDocuments';
import { WorkspaceWalkthrough, useWalkthrough } from '../components/journey/WorkspaceWalkthrough';
import { ProjectContextBar } from '../components/journey/ProjectContextBar';
import { StudioJourneyPlan, StudioTask } from '../components/journey/StudioTask';

import { useActiveProject, useProjectHref } from '../personal-workspace/context';
import { ConceptBoard } from '../design-studio/ConceptBoard';
const InspectStl = lazy(() => import('../design-studio/InspectStl').then(module => ({ default:module.InspectStl })));

export function DesignStudioHomePage() {
  const me = useSession();
  const project = useActiveProject();
  return me.demo ? (
    <div className="p-6">
      Design Studio is not available in the temporary demo.
    </div>
  ) : (
    <DesignStudioHome key={`${me.user.id}:${me.workspace.id}:${project?.id ?? 'legacy'}`} />
  );
}

function DesignStudioHome() {
  const guide = useWalkthrough();
  const active = useActiveProject();
  const projectHref = useProjectHref();
  const me = useSession();
  const [selected, select] = useProjectParam(me.workspace.id);
  const [params, setParams] = useSearchParams();
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => get<Project[]>('/projects') });
  const requestedProject = active?.id ?? params.get('project');
  const unavailableProject = !active && !!requestedProject && projects.isSuccess && !projects.data.some(project => project.id === requestedProject);
  const projectId = unavailableProject ? null
    : active?.id ?? projects.data?.find(project => project.id === selected)?.id ?? projects.data?.[0]?.id ?? null;
  const journey = useProjectJourney(projectId);
  const activities = journey.data?.stages.flatMap(stage => stage.activities) ?? [];
  const requestedStep = params.get('step');
  const designTask = activities.find(activity => activity.completionPolicy?.studioRequired);
  const suggestedStep = designTask ?? activities.find(activity =>
    ['design', 'prototype'].includes(stepLabel(activity).tool) && !['locked', 'completed'].includes(activity.state ?? '')
      && activity.status !== 'completed' && activity.status !== 'blocked' && !activity.waitingOn?.length
      && (me.workspace.mode !== 'team' || activity.assigneeId === me.user.id)
  );
  const step = requestedStep === null ? suggestedStep : activities.find(activity => activity.id === requestedStep);
  const records = useJourneyRecords(projectId);
  const sketches = useCadDocuments(projectId);
  const designs = records.data?.designs ?? [];
  const linkedIds = new Set(records.data?.records.filter(record => record.activityId === step?.id)
    .map(record => record.data.designId).filter((id): id is string => typeof id === 'string'));
  const stepDesigns = step ? designs.filter(item => item.activityId === step.id || linkedIds.has(item.id)) : [];
  const otherDesigns = step ? designs.filter(item => !stepDesigns.includes(item)) : designs;
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const view = params.get('view');
  const tab = view === 'concepts' || view === 'inspect' ? view : 'designs';
  const category=journey.data?.journey.adaptiveProfile?.category??'other';
  const {level}=useDesignLevel(projectId);
  const solid=['mechanical','physical','electronics','hybrid','other'].includes(category);
  const screens=['software','digital','marketplace','hybrid','other'].includes(category);
  const matches = (item:ProjectDesign) => (!filter || (item.format??item.kind) === filter) && item.label.toLowerCase().includes(search.trim().toLowerCase());
  const createdPath = useRef<string | null>(null);
  const create = useMutation({
    mutationFn: ({ name, projectId, activityId, kind, format }: { format?:string; name: string; projectId: string; activityId?: string; kind: DesignKind }) =>
      post<DesignDetail<ModelSource | DiagramSource>>('/designs', { title: name, kind, format, projectId, productId: null, journeyActivityId: activityId }),
    onSuccess: async (result, variables) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: recordsKey(variables.projectId) }),
        qc.invalidateQueries({ queryKey: journeyKeys.project(variables.projectId) })
      ]);
      setTitle('');
      const target = projectHref(designUrl(variables.kind, result.document.id, variables.projectId, variables.activityId));
      createdPath.current = target.split('?')[0];
      navigate(target);
    }
  });
  useEffect(() => {
    if (projectId && projectId !== selected) select(projectId);
  }, [projectId, selected]);
  useEffect(() => { setTitle(''); }, [projectId]);

  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    create.isPending && nextLocation.pathname !== createdPath.current
      && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search));
  useEffect(() => {
    if (blocker.state === 'blocked') blocker.reset();
  }, [blocker]);

  const canLink = !step || me.workspace.mode !== 'team' || step.assigneeId === me.user.id;
  return (
    <div className="min-h-full bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-5 sm:px-8">
          <h1 className="text-2xl font-semibold tracking-tight">{active ? 'Design' : 'Design Studio'}</h1>
          {projectId && !active && <ProjectContextBar />}
        </div>
      </header>
      <div className="mx-auto max-w-7xl space-y-4 px-4 py-5 sm:px-8">
        {projectId&&<DesignLevelBar project={projectId}/>}
        {!active && <WorkspaceWalkthrough guide={guide} surface="design" projectId={projectId ?? undefined} />}
        {!active && projects.isLoading && <Spinner label="Loading projects" />}
        {!active && projects.isError && <Button variant="secondary" onClick={() => void projects.refetch()}>Retry loading projects</Button>}
        {unavailableProject && <p role="alert" className="text-sm">This project is unavailable in your workspace.</p>}
        {projects.isSuccess && !unavailableProject && !projectId && <p className="text-sm">Start a project in <Link to="/?create=1" className="underline">Journey</Link> to save its designs here.</p>}
        {projectId && params.get('start') === '1' && designTask && <section className="space-y-2 rounded-xl bg-blue-50 p-4 text-sm text-blue-950 dark:bg-blue-950/60 dark:text-blue-100">
          <h2 className="font-semibold">Start with your design</h2>
          <p>We recommend making a first design and adding any materials you already know you’ll use. You can also start with the first step in Journey.</p>
          <Link className="font-semibold underline" to={projectHref(`/?project=${projectId}`)}>Start with Journey</Link>
        </section>}
        {projectId && <div className="flex flex-wrap items-center justify-between gap-2">
          <nav className="flex max-w-full flex-wrap gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-900" aria-label="Studio views">
            {Object.entries({ designs: 'Designs', concepts: 'Concept board', inspect: 'Inspect STL' }).filter(([key])=>key!=='inspect'||solid||tab==='inspect').map(([value, label]) => <button
              key={value} type="button" aria-pressed={tab === value}
              className={cx('min-h-10 rounded-lg px-2 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-blue-500 sm:px-3 sm:text-sm',
                tab === value ? 'bg-white text-blue-800 shadow-sm dark:bg-zinc-800 dark:text-blue-200' : 'text-zinc-600 hover:bg-white/60 dark:text-zinc-300 dark:hover:bg-zinc-800')}
              onClick={() => setParams(current => {
                const next = new URLSearchParams(current);
                next.set('view', value);
                return next;
              })}>{label}</button>)}
          </nav>
          {me.workspace.role !== 'member' && <Link className="inline-flex min-h-10 items-center text-sm font-medium text-blue-700 hover:underline dark:text-blue-300" to={`/external-reviews?project=${projectId}`}>Supplier and external reviews</Link>}
        </div>}
        {projectId && <ProjectTrace key={projectId} projectId={projectId} />}
        {projectId && tab === 'concepts' && <ConceptBoard key={`concepts:${projectId}`} projectId={projectId} designs={designs} />}
        {projectId && tab === 'inspect' && <Suspense fallback={<Spinner label="Loading STL viewer" />}><InspectStl /></Suspense>}
        {projectId && tab === 'designs' && <section aria-labelledby="project-designs" className="space-y-4">
          <h2 id="project-designs" className="text-lg font-semibold">Project designs</h2>
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_19rem]">
            <Card className="min-w-0 space-y-3 rounded-xl p-4 lg:col-start-2 lg:row-start-1">
              <h3 className="font-semibold">New design</h3>
              {activities.length > 0 && <label className="block max-w-md text-sm">Link new work to
                <Select className="mt-1" value={step?.id ?? ''} onChange={event => setParams(current => {
                  const next = new URLSearchParams(current);
                  if (!active) next.set('project', projectId);
                  next.set('step', event.target.value);
                  return next;
                }, { replace: true })}>
                  <option value="">Project only</option>
                  {activities.map(activity => <option key={activity.id} value={activity.id}>{stepLabel(activity).title}</option>)}
                </Select>
              </label>}
              {step && <div className="flex flex-wrap gap-3 text-sm font-semibold text-blue-700 dark:text-blue-300">
                <Link className="underline" to={projectHref(`/?project=${projectId}&step=${step.id}`)}>Back to Journey step</Link>
                <Link className="underline" to={projectHref(`/assistant?project=${projectId}&step=${step.id}`)}>Get help with this design</Link>
              </div>}
              {!canLink && <p className="text-sm">Only the person assigned to this step can attach work. Choose Project only to save a design without adding it to this step.</p>}
              <div data-kit={category} className="space-y-1 border-l-2 border-blue-500 pl-3 text-sm leading-6"><strong>Design in SV</strong> · {studioKits[category][0]}
              {level==='beginner'?<p>{studioAdvice[category]} Name your design below. Try the starter inside the editor.</p>:
                <p>{solid?'Dimensions and component placement · ':''}{screens?'Screen sizes and layers · ':''}Diagram records{level==='advanced'?' · Revision comparison and exports':''}</p>}</div>
              <form className="space-y-3"  onSubmit={event => {
                event.preventDefault();
                if (!title.trim() || create.isPending || journey.isLoading || !canLink) return;
                const submitter = (event.nativeEvent as SubmitEvent).submitter;
                const choice=submitter instanceof HTMLButtonElement?submitter.value:'';
                const format=['external','wireframe'].includes(choice)?choice:undefined;
                const kind = (!choice&&!solid)||choice==='diagram'||format ? 'diagram' : 'model';
                create.mutate({ name: title, projectId, activityId: step?.id, kind, format });
              }}>
                <label className="block text-sm">Design name<Input className="mt-1" required maxLength={120} value={title} onChange={event => setTitle(event.target.value)} /></label>
                <p className="text-sm font-medium">Choose how to start</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {solid&&<Button size="sm" type="submit" loading={create.isPending} disabled={journey.isLoading || !canLink || !title.trim()}>Create 3D model</Button>}
                  <Button size="sm" type="submit" value="diagram" variant="secondary" disabled={create.isPending || journey.isLoading || !canLink || !title.trim()}>Create diagram</Button>
                  {screens&&<Button size="sm" type="submit" value="wireframe" disabled={create.isPending||!canLink||!title.trim()}>Create wireframe</Button>}
                  <Button size="sm" type="submit" value="external" variant="secondary" disabled={create.isPending || journey.isLoading || !canLink || !title.trim()}>Use an external design tool</Button>
                </div>
                <p className="text-xs leading-5 text-zinc-600 dark:text-zinc-300">Original files are user-provided and have not undergone antivirus certification. High-risk formats stay disabled.</p>
              </form>
              {(create.error || journey.error) && <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">{(create.error || journey.error)?.message}</p>}
            </Card>
            <Card className="min-w-0 space-y-3 rounded-xl p-4 lg:col-start-1 lg:row-start-1">
              <h3 className="font-semibold">Saved designs</h3>
              {records.isLoading && <Spinner label="Loading designs" />}
              {records.isError && <div role="alert" className="space-y-2 text-sm">
                <p>Designs couldn’t be loaded.</p>
                <Button size="sm" variant="secondary" onClick={() => void records.refetch()}>Try again</Button>
              </div>}
              {designs.length > 0 && <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_12rem]">
                <Input aria-label="Search designs" placeholder="Search designs by name" value={search} onChange={event => setSearch(event.target.value)} />
                <Select aria-label="Design type" value={filter} onChange={event => setFilter(event.target.value)}>
                  <option value="">All types</option><option value="external">External designs</option><option value="wireframe">Wireframes</option><option value="model">3D models</option><option value="diagram">Diagrams</option><option value="sketch">Sketches</option>
                </Select>
              </div>}
              {designs.length > 0 && !designs.some(matches) && <p className="text-sm">No designs match your filters.</p>}
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {[...stepDesigns, ...otherDesigns].filter(matches).map(item =>
                  <DesignListItem key={item.id} item={item} projectId={projectId} returnStep={stepDesigns.includes(item) ? step?.id : undefined} />)}
              </div>
              {records.isSuccess && designs.length === 0 && <p className="text-sm text-zinc-600 dark:text-zinc-400">Create your first design to see it here.</p>}
            </Card>
          </div>
          {step && <StudioTask key={step.id} projectId={projectId} activity={step} />}
          {!step && <Link to="/materials" className="text-sm font-medium text-blue-700 underline dark:text-blue-300">Add materials to the workspace library</Link>}
          {step && <details className="rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-700">
            <summary className="cursor-pointer font-semibold">Files and designs for this step</summary>
            <StepFiles key={step.id} projectId={projectId} activity={step} disabled={!canLink} />
          </details>}
        </section>}
        {projectId && journey.data && <StudioJourneyPlan projectId={projectId} stages={journey.data.stages} />}
        <div className="flex flex-wrap gap-4 text-sm">
          {solid && sketches.isSuccess && <Link to={projectHref(projectId && step ? `/designs/sketches?project=${projectId}&step=${step.id}` : '/designs/sketches')} className="font-medium text-blue-700 hover:underline dark:text-blue-300">XY sketches</Link>}
          <Link to="/designs/diagrams" className="font-medium text-blue-700 hover:underline dark:text-blue-300">Workspace diagrams</Link>
        </div>
      </div>
    </div>
  );
}

function DesignListItem({ item, projectId, returnStep }: { item: ProjectDesign; projectId: string; returnStep?: string }) {
  const projectHref = useProjectHref();
  const kind = item.format==='external'?'External design':item.format==='wireframe'?'Wireframe':item.kind === 'model' ? '3D model' : item.kind === 'sketch' ? 'Sketch' : 'Diagram';
  const Icon = item.kind === 'model' ? Box : item.kind === 'sketch' ? PencilRuler : Network;
  return <article className="min-w-0 overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900/60">
    <div className="grid min-h-16 place-items-center border-b border-zinc-100 bg-zinc-50 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
      <Icon className="size-7" aria-hidden="true" />
    </div>
    <div className="space-y-1 p-3">
      <p className="text-xs text-zinc-600 dark:text-zinc-300">{kind} · Version {item.revision}{returnStep ? ' · Linked to this step' : ''}</p>
      <Link className="block break-words font-semibold text-blue-700 underline dark:text-blue-300" to={projectHref(designUrl(item.kind, item.id, projectId, returnStep ?? item.activityId ?? undefined))}>{item.label}</Link>
      {item.kind !== 'sketch' && <Link className="inline-block text-sm text-blue-700 underline dark:text-blue-300" to={projectHref(`/designs/${item.id}/review?version=${item.revision}`)}>Review version</Link>}
    </div>
  </article>;
}
