import { useId, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, PenTool, Route, Sparkles } from 'lucide-react';
import { Link } from 'react-router';
import { get, put } from '../../api/client';
import { useSession } from '../../api/hooks';
import { Button } from '../ui';

type Progress = { guide_key: string; step: number; completed: boolean };
const guideKey = 'first-project';
const steps = [
  { icon: Route, title: 'Find your next step', text: 'Journey turns your idea into a plan. Use Continue to open the next step, then save what you did right there.' },
  { icon: PenTool, title: 'Draw or build a model', text: 'Open Design Studio to draw a diagram or make a simple 3D model. You can link what you make to a step in your Journey.' },
  { icon: Sparkles, title: 'Ask for help', text: 'Open AI Assistant to ask about your project. Try “What should I work on next?” or “Explain this step.”' },
];
const demoSteps = [
  { icon: Route, title: 'Explore a sample project', text: 'Journey is a step-by-step plan. Open the next step to see what the sample project should do next.' },
  { icon: PenTool, title: 'Open a step to see the work', text: 'Select a step to read its instructions. Finished steps can include notes, files, or examples of work that was saved.' },
  { icon: Sparkles, title: 'Try a plan of your own', text: 'Use New project to describe an idea and preview a step-by-step plan in this temporary workspace.' },
];

export function WorkspaceWalkthrough({ automatic = false, projectId, onFinish }: {
  automatic?: boolean;
  projectId?: string;
  onFinish?: () => void;
}) {
  const me = useSession();
  const qc = useQueryClient();
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const demoKey = `walkthrough:${me.workspace.id}`;
  const [demoProgress, setDemoProgress] = useState<Progress | undefined>(() => {
    if (!me.demo) return;
    try {
      const stored = sessionStorage.getItem(demoKey);
      if (stored) return JSON.parse(stored) as Progress;
    } catch { /* Use in-memory progress when storage is unavailable. */ }
  });
  const queryKey = ['help-progress', me.user.id, me.workspace.id];
  const saved = useQuery({
    queryKey, queryFn: () => get<Progress[]>('/help/progress'), enabled: !me.demo,
  });
  const progress = me.demo ? demoProgress : saved.data?.find(item => item.guide_key === guideKey);
  const guide = me.demo ? demoSteps : steps;
  const lastStep = guide.length - 1;
  const step = Math.min(progress?.step ?? 0, lastStep);
  const done = Boolean(progress?.completed || progress?.step === guide.length);
  const save = useMutation({
    mutationFn: async ({ step, completed }: Progress) => {
      if (!me.demo) await put('/help/progress/first-project', { step, completed });
    },
    onSuccess: (_, next) => {
      if (me.demo) {
        setDemoProgress(next);
        try { sessionStorage.setItem(demoKey, JSON.stringify(next)); } catch { /* In-memory progress remains available. */ }
      } else {
        qc.setQueryData<Progress[]>(queryKey, current => [...(current ?? []).filter(item => item.guide_key !== guideKey), next]);
      }
      if (next.step === guide.length && automatic) onFinish?.();
      else requestAnimationFrame(() => heading.current?.focus());
    }
  });

  function update(nextStep: number, completed = false) {
    save.mutate({ guide_key: guideKey, step: nextStep, completed });
  }

  if (automatic && (done || (!me.demo && !saved.isSuccess))) return null;
  if (!me.demo && saved.isPending) return <p role="status" className="text-sm">Loading walkthrough…</p>;
  if (!me.demo && saved.isError) return <div className="text-sm" role="alert">
    Couldn’t load the walkthrough. <Button size="sm" variant="secondary" onClick={() => void saved.refetch()}>Try again</Button>
  </div>;

  const { icon: Icon, title, text } = guide[step];
  const description = step === 0
    ? projectId ? text
      : me.demo ? 'Open Journey to explore the steps in a sample plan or try creating your own.'
      : me.workspace.role === 'member' ? 'Journey shows your team’s plan. Open a project and look for the steps assigned to you.'
      : 'Tell us what you want to build and we’ll suggest a plan. Once you have a project, Journey shows what to do next.'
    : text;

  return <section aria-labelledby={headingId} className="rounded-2xl border border-blue-200 bg-white p-4 shadow-sm sm:p-5 dark:border-blue-900 dark:bg-zinc-900" aria-busy={save.isPending}>
    <div className="flex items-start gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#16598d] dark:bg-blue-950 dark:text-blue-200"><Icon className="size-5" aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-[#16598d] dark:text-blue-300">Quick walkthrough{!done && <span className="text-zinc-600 dark:text-zinc-400"> · {step + 1} of {guide.length}</span>}</p>
        <h2 ref={heading} tabIndex={-1} id={headingId} className="mt-1 text-lg font-semibold">{done ? 'Take the walkthrough again' : title}</h2>
        <p className="mt-1 max-w-prose text-sm leading-6 text-zinc-600 dark:text-zinc-300">{done ? 'Get a quick look at where to start and how to find help.' : description}</p>
      </div>
    </div>
    <div className="mt-4 flex flex-wrap items-center gap-2">
      {done ? <Button variant="secondary" disabled={save.isPending} onClick={() => update(0)}>Restart walkthrough</Button> : <>
        {step > 0 && <Button variant="secondary" size="sm" icon={<ArrowLeft className="size-4" aria-hidden="true" />} disabled={save.isPending} onClick={() => update(step - 1)}>Back</Button>}
        <Button size="sm" icon={<ArrowRight className="size-4" aria-hidden="true" />} disabled={save.isPending}
          onClick={() => update(step + 1, step === lastStep)}>{step === lastStep ? 'Finish walkthrough' : 'Next'}</Button>
        {!me.demo && step > 0 && <Link className="px-2 py-2 text-sm font-medium text-[#16598d] underline dark:text-blue-300"
          to={`${step === 1 ? '/designs' : '/assistant'}${projectId ? `?project=${projectId}` : ''}`}>
          {step === 1 ? 'Try Design Studio' : 'Open AI Assistant'}
        </Link>}
        {!automatic && step === 0 && <Link to="/" className="px-2 py-2 text-sm font-medium text-[#16598d] underline dark:text-blue-300">Open Journey</Link>}
        <Button size="sm" variant="ghost" disabled={save.isPending} onClick={() => update(guide.length, false)}>Skip walkthrough</Button>
      </>}
    </div>
    {save.isError && <p role="alert" className="mt-2 text-sm text-rose-700 dark:text-rose-300">Couldn’t save your progress. Please try again.</p>}
  </section>;
}
