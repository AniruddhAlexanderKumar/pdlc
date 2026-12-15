import { ProjectTrace } from '../components/journey/ProjectTrace';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useSearchParams } from 'react-router';
import { ArrowRight, Check, ChevronDown, Circle, Clock3, Compass, Lock, Minus, Plus, RotateCcw, Sparkles } from 'lucide-react';
import type { JourneyActivity, JourneyStageView, Project } from '@sv/shared';
import { get } from '../api/client';
import { useSession } from '../api/hooks';
import { useCreateStage, useProjectJourney } from '../api/projectJourney';
import { JourneyAdaptation } from '../components/journey/JourneyAdaptation';
import { NewProjectModal } from '../components/journey/NewProjectModal';
import { ProjectSelector } from '../components/journey/ProjectSelector';
import { StageDetail } from '../components/journey/StageDetail';
import { Button, Card, EmptyState, Input, Spinner, cx } from '../components/ui';
import { StepWork } from '../components/journey/StepWork';
import { stageTitles, stepLabel } from '../components/journey/stepLabels';
import { useSelectedProjectId, setSelectedProjectId } from '../lib/projectContext';
import { useActiveProject, useProjectHref } from '../personal-workspace/context';
import { WorkspaceWalkthrough, useWalkthrough } from '../components/journey/WorkspaceWalkthrough';

export function JourneyPage() {
  const project = useActiveProject();
  if (project) return <PersonalJourney key={project.id} />;
  return <LegacyJourney />;
}

function PersonalJourney() {
  const project = useActiveProject()!;
  const location = useLocation();
  const journey = useProjectJourney(project.id);
  const profile = journey.data?.journey.adaptiveProfile;
  return <>
    <div className="mx-auto max-w-6xl px-4 pt-5 sm:px-8">
      <h1 className="text-2xl font-semibold tracking-tight">Journey</h1>
      {location.state?.createdProject === project.id && <p role="status" className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">
        {project.source === 'ai' ? 'Your AI-personalized Journey is ready.' : 'Your Journey is ready. It uses the built-in planning guidance for your idea.'}
      </p>}
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer font-semibold">Product idea and planning assumptions</summary>
        <div className="mt-2 space-y-3">
          <p className="whitespace-pre-wrap break-words">{project.originalIdea}</p>
          {project.source && <p><strong>How it was prepared</strong> · {project.source === 'ai' ? 'AI-personalized guidance' : 'Built-in planning guidance'}</p>}
          {profile?.objective && <p><strong>{profile.provenance?.objective === 'inferred' ? 'Suggested starting goal' : 'Development objective'}</strong> · {profile.objective}</p>}
          {profile?.provenance && <ul>{(['audience', 'stage', 'schedule', 'budget', 'resources'] as const).map(key =>
            profile[key] && <li key={key} className="break-words"><strong className="capitalize">{key}</strong> · {profile[key]} ({profile.provenance?.[key] === 'inferred' ? 'suggested from your idea' : profile.provenance?.[key]})</li>
          )}</ul>}
          {Boolean(profile?.statedRequirements?.length) && <div><p className="font-semibold">Requirements you stated</p>
            <ul className="list-disc pl-5">{profile!.statedRequirements!.map((requirement, index) => <li key={index}>{requirement}</li>)}</ul>
          </div>}
          {Boolean(profile?.assumptions?.length) && <div><p className="font-semibold">Assumptions to check</p>
            <ul className="list-disc pl-5">{profile!.assumptions!.map((value, index) => <li key={index}>{value}</li>)}</ul>
          </div>}
        </div>
      </details>
    </div>
    <JourneyBody projectId={project.id} projectKey={project.key} />
  </>;
}

function LegacyJourney() {
  const me = useSession();
  const [params, setParams] = useSearchParams();
  const contextProjectId = useSelectedProjectId(me.workspace.id);
  const [creating, setCreating] = useState(false);
  const guide = useWalkthrough();
  const requestedCreate = params.get('create') === '1';
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => get<Project[]>('/projects') });

  const projectList = projects.data ?? [];
  const paramProject = params.get('project');
  const selectedId = useMemo(() => {
    if (paramProject && projectList.some((p) => p.id === paramProject)) return paramProject;
    if (contextProjectId && projectList.some((p) => p.id === contextProjectId)) return contextProjectId;
    return projectList[0]?.id ?? null;
  }, [paramProject, contextProjectId, projectList]);

  // Selecting in the header updates BOTH the shared context and the URL —
  // otherwise the ?project= param keeps pointing at the previous project and
  // the resolution below would immediately revert the choice.
  const selectProject = useCallback(
    (id: string) => {
      setSelectedProjectId(me.workspace.id, id);
      setParams(
        (next) => {
          next.set('project', id);
          next.delete('step');
          return next;
        },
        { replace: true }
      );
    },
    [me.workspace.id, setParams]
  );

  useEffect(() => {
    if (paramProject && projects.isSuccess && !projectList.some(project => project.id === paramProject)) return;
    if (selectedId && selectedId !== contextProjectId) setSelectedProjectId(me.workspace.id, selectedId);
    if (requestedCreate && me.workspace.role !== 'member') setCreating(true);
    if (requestedCreate || (projects.isSuccess && selectedId !== paramProject)) {
      setParams(current => {
        const next = new URLSearchParams(current);
        next.delete('create');
        if (selectedId) next.set('project', selectedId);
        else if (projects.isSuccess) next.delete('project');
        return next;
      }, { replace: true });
    }
  }, [selectedId, contextProjectId, paramProject, projectList, me.workspace.id, me.workspace.role, setParams, projects.isSuccess, requestedCreate]);

  function projectCreated(project: Project) {
    setCreating(false);
    setParams({ project: project.id }, { replace: true });
  }

  const walkthrough = <WorkspaceWalkthrough key={`${me.user.id}:${me.workspace.id}:${guide.step}`}
    guide={guide} surface="journey" projectId={selectedId ?? undefined} />;

  if (projects.isLoading) return <Spinner label="Loading your journeys" />;

  if (projects.isError) {
    return (
      <div className="m-6 rounded-lg border border-rose-200 bg-white p-5 text-sm dark:border-rose-900 dark:bg-zinc-900" role="alert">
        <p>We couldn’t load your projects.</p>
        <Button className="mt-3" variant="secondary" onClick={() => void projects.refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  if (paramProject && projects.isSuccess && !projectList.some(item => item.id === paramProject)) {
    return <p role="alert" className="p-6">This project is unavailable in your workspace.</p>;
  }
  if (projectList.length === 0) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-5 py-6 md:px-8">
        {walkthrough}
        <div>
          <EmptyState
            icon={<Compass className="h-6 w-6" />}
            title={me.workspace.role === 'member' ? 'No projects yet' : 'Start with your idea'}
            body={me.workspace.role === 'member' ? 'Ask your workspace admin when a project will be ready.' : 'Describe what you want to build. You can look over the plan before starting.'}
            action={me.workspace.role !== 'member' ? (
              <div className="flex flex-wrap justify-center gap-3">
                <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>Create a project</Button>
                {me.workspace.mode === 'team' && !me.demo && <Link to="/projects/manage"
                  className="inline-flex min-h-10 items-center text-sm font-medium text-blue-700 underline dark:text-blue-300">Manage projects</Link>}
              </div>
            ) : undefined}
          />
        </div>
        {creating && <NewProjectModal onClose={() => setCreating(false)} onCreated={projectCreated} />}
      </div>
    );
  }

  const project = projectList.find((p) => p.id === selectedId) ?? projectList[0];

  return (
    <>
      <JourneyHeader project={project} onSelect={selectProject} onCreate={() => setCreating(true)} />
      <div className="mx-auto max-w-6xl px-4 pt-4 empty:hidden sm:px-8">{walkthrough}</div>
      <JourneyBody key={project.id} projectId={project.id} projectKey={project.key} onStepOpened={() => guide.advance(0)} />
      {creating && <NewProjectModal onClose={() => setCreating(false)} onCreated={projectCreated} />}
    </>
  );
}

function JourneyHeader({ project, onSelect, onCreate }: { project: Project; onSelect: (id: string) => void; onCreate: () => void }) {
  const me = useSession();
  return (
    <header className="border-b border-slate-200 bg-white px-5 pb-4 pt-5 dark:border-zinc-800 dark:bg-zinc-900 md:px-8">
      <div className="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-zinc-600 dark:text-zinc-400">Journey</p>
          <h1 className="mt-1 break-words text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
            <span className="mr-2 rounded bg-blue-50 px-1.5 py-0.5 align-middle text-sm font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300">{project.key}</span>
            {project.name}
          </h1>
          {project.description && <p className="mt-1 max-w-2xl break-words text-sm text-slate-500 dark:text-zinc-400">{project.description}</p>}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <ProjectSelector selectedId={project.id} onSelect={onSelect} onCreate={onCreate} />
          {!me.demo && me.workspace.mode === 'team' && me.workspace.role !== 'member' && <Link to="/projects/manage" className="inline-flex min-h-10 items-center px-2 text-sm font-medium text-blue-700 hover:underline dark:text-blue-300">Manage projects</Link>}
          {!me.demo && <Link to={`/assistant?project=${project.id}`} className="inline-flex min-h-10 items-center gap-1.5 px-1 text-sm font-semibold text-blue-700 hover:underline dark:text-blue-300">
            <Sparkles aria-hidden="true" className="h-4 w-4" /> Ask Orbit
          </Link>}
        </div>
      </div>
    </header>
  );
}

function JourneyBody({ projectId, projectKey, onStepOpened }: { projectId: string; projectKey: string; onStepOpened?: () => void }) {
  const project = useActiveProject();
  const projectHref = useProjectHref();
  const me = useSession();
  const journey = useProjectJourney(projectId);
  const [params, setParams] = useSearchParams();
  const [history, setHistory] = useState<string | null>(null);
  const returnStep = useRef(params.get('step'));

  useEffect(() => {
    const step = returnStep.current;
    if (!journey.isSuccess || !step) return;
    const panel = document.getElementById(step);
    if (!panel) return;
    const frame = requestAnimationFrame(() => {
      panel.scrollIntoView({ block: 'start' });
      document.getElementById(`open-step-${step}`)?.focus({ preventScroll: true });
      returnStep.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [journey.isSuccess]);

  function open(id: string) {
    if (id) onStepOpened?.();
    setParams((next) => {
      if (!project) next.set('project', projectId);
      next.set('step', id);
      return next;
    }, { replace: true });
  }

  function goTo(id: string, activity: boolean) {
    if (activity) open(id);
    else setHistory(id);
    requestAnimationFrame(() => {
      const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
      document.getElementById(id)?.scrollIntoView({ block: 'start', behavior });
      document.getElementById(activity ? `open-step-${id}` : `records-${id}`)?.focus({ preventScroll: true });
    });
  }

  if (journey.isLoading) return <div className="p-6"><Spinner label="Loading journey" /></div>;
  if (journey.isError || !journey.data) return <div className="space-y-2 p-6" role="alert">
    <p>{journey.error?.message ?? 'We could not load your Journey.'}</p>
    <Button variant="secondary" onClick={() => void journey.refetch()}>Try again</Button>
  </div>;

  const { stages, summary } = journey.data;
  const adaptive = Boolean(journey.data.journey.adaptiveProfile);
  const activities = stages.flatMap((stage) => stage.activities);
  const nextAction = summary.nextAction;
  const next = activities.find((activity) => activity.id === nextAction?.activityId);
  const nextLabel = next ? stepLabel(next) : null;
  const current = stages.find((stage) => stage.id === nextAction?.stageId)
    ?? stages.find((stage) => stage.totalUnits > 0 && stage.state !== 'completed' && stage.state !== 'not_applicable');
  const initialStep = params.get('step');
  const openStep = initialStep === '' || activities.some((activity) => activity.id === initialStep) ? initialStep : next?.id;
  const blocked = activities.filter((activity) => activity.status === 'blocked');
  const designTask = activities.find(activity => activity.completionPolicy?.studioRequired && activity.state !== 'completed');
  const reviewNext = nextAction?.action === 'review';
  const team = me.workspace.mode === 'team';
  const canReview = (!adaptive && !team) || me.workspace.role !== 'member';
  const alternatives = activities.filter(a => adaptive && a.id !== next?.id && !a.skipped
    && ['available', 'in_progress', 'needs_revision'].includes(a.state ?? '') && !a.waitingOn.length
    && (!team || a.assigneeId === me.user.id));
  const waiting = activities.find(a => a.reviewState === 'pending' && !a.skipped);
  const complete = summary.percent === 100 && !current;
  return <div className="mx-auto max-w-6xl space-y-5 px-4 py-5 sm:px-8 sm:py-7">
    <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_13rem]">
      <div className="min-w-0 space-y-5">
        <Card className="overflow-hidden rounded-2xl border-t-4 border-t-blue-500">
          <div className="space-y-4 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 basis-full sm:flex-1">
                <p className="text-sm font-semibold text-blue-700 dark:text-blue-300">
                  {complete ? 'Status' : current ? `Next step · ${stageTitle(current)}` : 'Next step'}
                </p>
                <h2 className="mt-1 break-words text-xl font-semibold sm:text-2xl">{nextLabel?.title ?? (complete ? 'Journey complete' : current ? adaptive && waiting ? `Waiting for review · ${waiting.title}` : adaptive && team ? 'Check assignments and blockers' : 'Finish the work in this stage' : 'Add work to your Journey')}</h2>
                {nextLabel && <p className="mt-1 break-words text-sm text-zinc-600 dark:text-zinc-300">{nextAction?.reason || nextLabel.description}</p>}
              </div>
              {team && next && <p className="text-sm text-zinc-600 dark:text-zinc-300">
                {next.assigneeName ? `Assigned to ${next.assigneeName}` : 'Waiting for a team assignment'}
              </p>}
              {(next || current) && <Button icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />} onClick={() => {
                if (next) goTo(next.id, true);
                else if (current) goTo(current.id, false);
              }}>{reviewNext ? canReview ? 'Open review' : 'View review' : team && next && !next.assigneeId && canReview ? 'Assign next step'
                : team && next && next.assigneeId !== me.user.id ? 'View next step'
                : nextAction?.action === 'revise' ? 'Review changes' : next ? 'Continue' : 'View stage work'}</Button>}
            </div>
            <div>
              <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
                <label htmlFor="journey-progress" className="font-medium">Journey progress</label>
                <span className="text-zinc-600 dark:text-zinc-300">{summary.percent}% · {summary.stagesCompleted} of {summary.stagesTotal} stages</span>
              </div>
              <progress id="journey-progress" className="block h-2 w-full overflow-hidden rounded-full accent-blue-600" max={100} value={summary.percent} />
            </div>
          </div>
          <div className="space-y-2 border-t border-zinc-200 px-5 py-3 text-sm dark:border-zinc-800 sm:px-6">
            {alternatives.length > 0 && <details>
              <summary className="cursor-pointer font-semibold">Other work you can start ({alternatives.length})</summary>
              {alternatives.map(a => <button type="button" key={a.id} className="block py-1 text-left text-blue-700 underline dark:text-blue-300" onClick={() => goTo(a.id, true)}>{stepLabel(a).title}</button>)}
            </details>}
            {designTask && !designTask.waitingOn.length && designTask.status !== 'blocked' && (!team || designTask.assigneeId === me.user.id) && !me.demo && <p>
              <Link className="font-semibold text-blue-700 underline dark:text-blue-300"
                to={projectHref(`/designs?project=${projectId}&step=${designTask.id}`)}>Open Design Studio</Link>
              {' · Recommended early. Required before prototyping or testing.'}
            </p>}
            {blocked.length > 0 && <details>
              <summary className="cursor-pointer font-semibold">What’s holding up work? ({blocked.length})</summary>
              <ul className="mt-1 space-y-1">
                {blocked.map((activity) => <li key={activity.id} className="break-words">
                  <button className="font-medium text-blue-700 underline dark:text-blue-300" type="button" onClick={() => goTo(activity.id, true)}>{stepLabel(activity).title}</button>
                  <span className="text-zinc-600 dark:text-zinc-400"> · {activity.blockedReason || 'This step is blocked.'}</span>
                </li>)}
              </ul>
            </details>}
            <details>
              <summary className="cursor-pointer font-semibold">Ready to release?
                <span className="ml-2 font-normal text-zinc-600 dark:text-zinc-400">
                  {summary.readiness?.state === 'ready' ? 'All required checks passed' : summary.readiness?.state === 'not_ready' ? `${summary.readiness.blockers.length} open ${summary.readiness.blockers.length === 1 ? 'check' : 'checks'}` : 'More work needed'}
                </span>
              </summary>
              {summary.readiness?.blockers.length ? <ul className="mt-2 space-y-2">
                {summary.readiness.blockers.map((blocker) => <li key={`${blocker.activityId}-${blocker.reason}`} className="break-words">
                  <button className="font-medium text-blue-700 underline dark:text-blue-300" type="button" onClick={() => goTo(blocker.activityId, true)}>{blocker.title}</button>
                  <span className="text-zinc-600 dark:text-zinc-400"> · {blocker.reason}</span>
                </li>)}
              </ul> : <p className="mt-2 text-zinc-600 dark:text-zinc-400">
                {summary.readiness?.state === 'ready' ? 'Your project has met the checks in its plan. External certification and release decisions are separate.' : 'Save the plans, test results and files asked for in your Journey to complete these checks.'}
              </p>}
            </details>
          </div>
        </Card>
        <ProjectTrace key={projectId} projectId={projectId} inJourney />
        <JourneyAdaptation projectId={projectId} adaptive={adaptive} />
        {stages.length > 1 && <label className="block text-sm font-medium lg:hidden">
          Jump to a stage
          <select className="mt-1 block min-h-11 w-full rounded-lg border bg-white px-3 dark:bg-zinc-900"
            value="" onChange={event => {
              const heading = document.getElementById(`stage-title-${event.target.value}`);
              heading?.focus({ preventScroll: true });
              heading?.scrollIntoView({ block: 'center' });
            }}>
            <option disabled value="">Choose from {stages.length} stages</option>
            {stages.map(stage => <option key={stage.id} value={stage.id}>
              {stageTitle(stage)}{stage.state === 'completed' ? ' · Complete' : stage.id === current?.id ? ' · Current' : ''}
            </option>)}
          </select>
        </label>}
        <section aria-labelledby="journey-stages" className="space-y-3">
          <h2 id="journey-stages" className="text-lg font-semibold">Project stages</h2>
          {stages.map((stage) => {
            const active = stage.id === current?.id;
            const title = stageTitle(stage);
            const state = stage.state === 'not_applicable' ? 'Not applicable'
              : stage.state === 'completed' ? 'Complete' : active ? 'Current stage'
              : stage.totalUnits === 0 ? 'No steps yet' : 'Upcoming';
            const legacyLocked = !adaptive && Boolean(current && stage.position > current.position);
            return <section key={stage.id} id={stage.id} className={cx("scroll-m-4 rounded-xl border bg-white dark:bg-zinc-900", active ? "border-blue-300 dark:border-blue-800" : "border-zinc-200 dark:border-zinc-800")} aria-current={active ? 'step' : undefined} aria-labelledby={`stage-title-${stage.id}`}>
              <div className={cx('flex flex-wrap items-center justify-between gap-2 rounded-t-xl border-b border-zinc-100 px-4 py-3 dark:border-zinc-800', active && 'bg-blue-50/60 dark:bg-blue-950/40')}>
                <h3 id={`stage-title-${stage.id}`} tabIndex={-1} className="min-w-0 break-words text-base font-semibold">{title}</h3>
                <p className={cx('text-xs', active ? 'font-semibold text-blue-700 dark:text-blue-300' : 'text-zinc-600 dark:text-zinc-400')}>{state}</p>
              </div>
              {stage.milestone && (active || stage.milestone.achieved) && <p className="px-4 pt-2 text-xs text-zinc-600 dark:text-zinc-300">
                {stage.milestone.achieved ? 'Milestone reached' : 'Milestone'} · {stage.milestone.completed} of {stage.milestone.required} required steps complete
                {' · Evidence ready for '}{stage.milestone.evidenceReady}
                {stage.milestone.reviewsNeeded > 0 && <> · {stage.milestone.reviewsApproved} of {stage.milestone.reviewsNeeded} workspace reviews approved</>}
              </p>}
              <ol className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {stage.activities.map(activity => <PathStep
                  key={activity.id}
                  projectId={projectId}
                  activity={activity}
                  guidance={journey.data?.journey.adaptiveProfile?.guidance}
                  selected={activity.id === openStep}
                  recommended={activity.id === next?.id}
                  locked={legacyLocked && activity.status !== 'completed'}
                  onSelect={() => open(activity.id === openStep ? '' : activity.id)}
                  onContinue={next && next.id !== activity.id ? () => goTo(next.id, true) : undefined}
                />)}
              </ol>
              {(!legacyLocked || stage.totalUnits === 0) && <details open={history === stage.id ? true : undefined} className="border-t border-zinc-100 px-2 text-sm dark:border-zinc-800">
                <summary id={`records-${stage.id}`} className="cursor-pointer px-3 py-2 font-medium text-zinc-600 dark:text-zinc-300" onClick={() => {
                  if (history === stage.id) setHistory(null);
                }}>Project history and step details{stage.issues.length ? ` (${stage.issues.length} team tasks)` : ''}</summary>
                <div className="rounded-xl bg-zinc-50 text-left dark:bg-zinc-950">
                  <HistoryWork projectId={projectId} projectKey={projectKey} stage={stage} allActivities={activities} adaptive={adaptive} onStep={(id) => goTo(id, true)} />
                </div>
              </details>}
            </section>;
          })}
        </section>
        {canReview && <details className="text-sm">
          <summary className="cursor-pointer font-medium">Customize this path</summary>
          <AddStage projectId={projectId} />
        </details>}
      </div>
      {stages.length > 1 && <nav aria-label="Jump to a stage" className="hidden min-w-0 rounded-2xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900 lg:sticky lg:top-5 lg:col-start-2 lg:row-start-1 lg:block lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto">
        <p className="px-2 pb-1 text-xs font-semibold text-zinc-600 dark:text-zinc-400">Jump to a stage</p>
        <ol className="space-y-1 p-1">
          {stages.map(stage => <li key={stage.id}>
            <a href={`#${stage.id}`} aria-current={stage.id === current?.id ? 'step' : undefined}
              className={cx('flex min-h-9 items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:hover:bg-zinc-800',
                stage.id === current?.id && 'bg-blue-50 font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-200')}
              onClick={event => {
                if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                document.getElementById(stage.id)?.scrollIntoView({ block: 'start' });
                document.getElementById(`stage-title-${stage.id}`)?.focus({ preventScroll: true });
              }}>
              {stage.state === 'completed' ? <Check aria-label="Complete" className="size-4 shrink-0 text-emerald-700 dark:text-emerald-400" /> : <Circle aria-hidden="true" className="size-3.5 shrink-0 text-zinc-500" />}
              <span className="[overflow-wrap:anywhere]">{stageTitle(stage)}</span>
            </a>
          </li>)}
        </ol>
      </nav>}
    </div>
  </div>;
}

function stageTitle(stage: JourneyStageView) {
  return stageTitles[stage.name] ?? stage.name;
}

const pathStates = {
  completed: { label: 'Done', icon: Check, tone: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300' },
  available: { label: 'Available', icon: Circle, tone: 'border-blue-200 bg-white text-blue-700 dark:border-blue-900 dark:bg-zinc-900 dark:text-blue-300' },
  in_progress: { label: 'In progress', icon: ArrowRight, tone: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-300' },
  in_review: { label: 'Under review', icon: Clock3, tone: 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-900 dark:bg-violet-950 dark:text-violet-300' },
  needs_revision: { label: 'Needs revision', icon: RotateCcw, tone: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300' },
  locked: { label: 'Locked', icon: Lock, tone: 'border-zinc-200 bg-zinc-100 text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400' },
  skipped: { label: 'Skipped', icon: Minus, tone: 'border-zinc-200 bg-zinc-100 text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400' }
} as const;

function PathStep({ projectId, activity, guidance, selected, recommended, locked, onSelect, onContinue }: {
  projectId: string;
  activity: JourneyActivity;
  guidance?: 'guided' | 'concise';
  selected: boolean;
  recommended: boolean;
  locked: boolean;
  onSelect: () => void;
  onContinue?: () => void;
}) {
  const { title, optional } = stepLabel(activity);
  const state = activity.skipped ? 'skipped'
    : locked ? 'locked'
    : activity.state ?? (activity.waitingOn.length > 0 || activity.status === 'blocked' ? 'locked'
      : activity.status === 'not_started' ? 'available' : activity.status);
  const { label, icon: Icon, tone } = pathStates[state];
  return <li id={activity.id} className="scroll-m-4">
    <button
      id={`open-step-${activity.id}`}
      type="button"
      aria-expanded={selected}
      aria-controls={selected ? `work-${activity.id}` : undefined}
      aria-current={recommended ? 'step' : undefined}
      onClick={onSelect}
      className="group flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-blue-500 dark:hover:bg-zinc-800"
    >
      <span className={cx(
        'flex size-8 shrink-0 items-center justify-center rounded-full border',
        tone,
        recommended && 'ring-2 ring-blue-500 ring-offset-2 dark:ring-offset-zinc-950',
      )}><Icon className="size-[18px]" aria-hidden="true" /></span>
      <span className={cx(
        'min-w-0 flex-1',
        recommended || selected ? 'text-blue-800 dark:text-blue-300' : '',
        state === 'locked' ? 'text-zinc-600 dark:text-zinc-400' : 'group-hover:border-blue-300 dark:group-hover:border-blue-700',
      )}>
        <span className="flex items-start justify-between gap-2">
          <span className="break-words font-semibold [overflow-wrap:anywhere]">{title}</span>
          <ChevronDown aria-hidden="true" className={cx('mt-0.5 size-4 shrink-0 text-zinc-500 motion-safe:transition-transform', selected && 'rotate-180')} />
        </span>
        <span className="mt-0.5 block text-xs text-zinc-600 dark:text-zinc-400">{label}{optional && !activity.skipped && ' · Optional'}</span>
        {state === 'locked' && <span className="block text-xs">{activity.waitingOn.length
          ? 'Finish first · ' + activity.waitingOn.map(item => item.title).join(', ')
          : activity.blockedReason || (locked ? 'Finish the current stage first.' : 'Resolve the recorded block before continuing.')}</span>}
      </span>
    </button>
    {selected && <div id={`work-${activity.id}`} className="mx-3 mb-3 rounded-lg border border-zinc-200 bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950">
      <StepWork key={activity.id} projectId={projectId} activity={activity} defaultGuidance={guidance} locked={state === 'locked'} onContinue={onContinue} />
    </div>}
  </li>;
}

function AddStage({ projectId }: { projectId: string }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const add = useCreateStage(projectId);
  return <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={event => {
    event.preventDefault();
    add.mutate({ name, description }, { onSuccess: () => { setName(''); setDescription(''); } });
  }}>
    <label>Stage name<Input maxLength={120} required value={name} onChange={event => setName(event.target.value)} /></label>
    <label>Description (optional)<Input maxLength={2000} value={description} onChange={event => setDescription(event.target.value)} /></label>
    <Button type="submit" variant="secondary" loading={add.isPending}>Add stage</Button>
    {add.error && <p role="alert">{add.error.message}</p>}
  </form>;
}

function HistoryWork(props: Parameters<typeof StageDetail>[0]) {
  const [opened, setOpened] = useState(false);
  return opened ? <StageDetail {...props} /> : <Button className="ml-3" size="sm" variant="secondary" onClick={() => setOpened(true)}>Show stage records and settings</Button>;
}
