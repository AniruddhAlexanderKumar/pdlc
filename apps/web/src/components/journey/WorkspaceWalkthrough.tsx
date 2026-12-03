import { useId, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageCircle, PenTool, Route } from 'lucide-react';
import { Link } from 'react-router';
import { makeModelStl } from '@sv/cad-core';
import { get, put } from '../../api/client';
import { useSession } from '../../api/hooks';
import { StlViewer } from '../../cad/StlViewer';
import { Button } from '../ui';

type Progress = { guide_key: string; step: number; completed: boolean };
const guideKey = 'first-project';
const end = 3;

export function useWalkthrough() {
  const me = useSession();
  const qc = useQueryClient();
  const key = ['help-progress', me.user.id, me.workspace.id];
  const storageKey = `walkthrough:${me.workspace.id}`;
  const saved = useQuery({
    queryKey: key,
    queryFn: async () => {
      if (!me.demo) return get<Progress[]>('/help/progress');
      try {
        const stored = sessionStorage.getItem(storageKey);
        if (stored) return [JSON.parse(stored) as Progress];
      } catch { /* The query cache also keeps demo progress for this visit. */ }
      return [];
    },
    staleTime: me.demo ? Infinity : 15_000
  });
  const progress = saved.data?.find(item => item.guide_key === guideKey);
  const step = progress?.completed ? end : progress?.step ?? 0;
  const save = useMutation({
    mutationFn: async (next: Progress) => {
      await qc.cancelQueries({ queryKey: key });
      if (!me.demo) await put('/help/progress/first-project', { step: next.step, completed: next.completed });
      else {
        try { sessionStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* The query cache still tracks progress. */ }
      }
    },
    onSuccess: (_, next) => qc.setQueryData<Progress[]>(key, current => [
      ...(current ?? []).filter(item => item.guide_key !== guideKey), next
    ])
  });
  function update(next: number, completed = false) {
    if (saved.isSuccess && !save.isPending) save.mutate({ guide_key: guideKey, step: next, completed });
  }
  function advance(expected: number) {
    if (step === expected) update(expected + 1, expected + 1 === end);
  }
  return { step, saved, save, update, advance };
}

export function WorkspaceWalkthrough({ guide, surface, projectId }: {
  guide: ReturnType<typeof useWalkthrough>;
  surface: 'journey' | 'design' | 'assistant' | 'help';
  projectId?: string;
}) {
  const me = useSession();
  const id = useId();
  const [practiceStep, setPracticeStep] = useState(false);
  const [shape, setShape] = useState<'rectangle' | 'circle'>('rectangle');
  const { step, saved, save, update, advance } = guide;
  const model = useMemo(() => step === 1 && (surface === 'design' || me.demo && surface === 'journey')
    ? makeModelStl({ profile: shape, width: 40, depth: 30, height: 16 }) : null, [shape, surface, me.demo, step]);
  const query = projectId ? `?project=${projectId}` : '';
  const showPractice = step === 1 && (surface === 'design' || Boolean(me.demo && surface === 'journey'));
  const Icon = step === 1 ? PenTool : step === 2 ? MessageCircle : Route;

  if (surface !== 'help' && (step === end || !saved.isSuccess ||
    surface === 'design' && step === 0 || surface === 'assistant' && step !== 2)) return null;
  if (saved.isPending) return <p role="status">Loading walkthrough…</p>;
  if (saved.isError) return <Button variant="secondary" onClick={() => void saved.refetch()}>Reload walkthrough</Button>;

  const title = step === end ? 'Take the walkthrough again'
    : step === 0 ? 'Find your next step' : step === 1 ? 'Try a 3D design' : me.demo ? 'Check your plan' : 'Send your first message';
  const text = step === end ? me.demo ? 'Try the sample Journey, a practice shape and a quick question.' : 'Try three short activities in Journey, Design Studio and AI Assistant.'
    : step === 0 ? projectId && surface === 'journey'
      ? 'Select Continue or open a step below to see what to do. You can come back here to move on.'
      : 'Open the practice step to see how Journey gives you one thing to do at a time.'
    : step === 1 ? 'Try changing a box into a cylinder. Drag the practice model to see it from another angle.'
    : me.demo ? 'Pick what you would do before building the whole lamp.'
    : 'Send a message in the chat to finish. Try “What should I work on next?” if you have a project, or “How do I create a project?”';
  return <section aria-labelledby={id} className="rounded-xl border border-blue-200 bg-white p-4 shadow-sm dark:border-blue-900 dark:bg-zinc-900">
    <p className="flex items-center gap-2 text-sm font-semibold text-blue-700 dark:text-blue-300">
      <Icon className="size-4" aria-hidden="true" /> Quick walkthrough {step < end && `· ${step + 1} of ${end}`}
    </p>
    <h2 id={id} className="mt-1 text-lg font-semibold">{title}</h2>
    <p className="mt-1 text-sm leading-6 text-zinc-600 dark:text-zinc-300">{text}</p>
    {step === 0 && !projectId && surface !== 'help' && <>
      <Button className="mt-3" size="sm" variant="secondary" aria-expanded={practiceStep} onClick={() => setPracticeStep(open => !open)}>Open practice step</Button>
      {practiceStep && <div className="mt-3 rounded-lg bg-blue-50 p-3 text-sm dark:bg-blue-950">
        <h3 className="font-semibold">Find out who needs the lamp</h3>
        <p className="mt-1">Ask someone who shares a room when they need a reading light and what they use now.</p>
        <Button className="mt-3" size="sm" disabled={save.isPending} onClick={() => advance(0)}>I opened the step</Button>
      </div>}
    </>}
    {showPractice && model && <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
      <StlViewer bytes={model} height={165} autoRotate={false} />
      <div className="flex flex-wrap content-start gap-2 sm:max-w-44">
        <Button size="sm" variant="secondary" aria-pressed={shape === 'rectangle'} onClick={() => setShape('rectangle')}>Box</Button>
        <Button size="sm" variant="secondary" aria-pressed={shape === 'circle'} onClick={() => setShape('circle')}>Cylinder</Button>
        <Button size="sm" disabled={shape !== 'circle' || save.isPending} onClick={() => advance(1)}>Continue walkthrough</Button>
      </div>
    </div>}
    {step === 2 && me.demo && surface === 'journey' && <div className="mt-3 flex flex-wrap gap-2">
      <Button size="sm" variant="secondary" disabled={save.isPending} onClick={() => setPracticeStep(true)}>Build the final lamp immediately</Button>
      <Button size="sm" disabled={save.isPending} onClick={() => advance(2)}>Test a simple version first</Button>
      {practiceStep && <p role="status" className="basis-full text-sm">Try a smaller test first, so you can learn what to change before building the whole lamp.</p>}
    </div>}
    <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
      {step === end ? <Button size="sm" variant="secondary" disabled={save.isPending} onClick={() => update(0)}>Restart walkthrough</Button> : <>
        {surface === 'help' && <Link className="font-semibold text-blue-700 underline dark:text-blue-300" to="/">Open Journey to continue</Link>}
        {step === 1 && !showPractice && surface !== 'help' && <Link className="font-semibold text-blue-700 underline dark:text-blue-300" to={`/designs${query}`}>Try Design Studio</Link>}
        {step === 2 && !me.demo && surface !== 'assistant' && surface !== 'help' && <Link className="font-semibold text-blue-700 underline dark:text-blue-300" to={`/assistant${query}`}>Open AI Assistant</Link>}
        {step > 0 && <Button size="sm" variant="ghost" disabled={save.isPending} onClick={() => { setPracticeStep(false); update(step - 1); }}>Back</Button>}
        <Button size="sm" variant="ghost" disabled={save.isPending} onClick={() => update(end)}>Skip walkthrough</Button>
      </>}
    </div>
    {save.isError && <p role="alert" className="mt-2 text-sm text-rose-700 dark:text-rose-300">Couldn’t save your progress. Please try again.</p>}
  </section>;
}
